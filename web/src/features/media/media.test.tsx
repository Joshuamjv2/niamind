import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, apiError } from '@/test/api';
import { setAccessToken } from '@/data/http/session';
import type { Media, MediaLimits } from '@/data/api/dto';
import { Photo } from './Photo';
import { PhotoPicker } from './PhotoPicker';
import { checkFile, uploadPhoto, waitUntilReady } from './upload';

const LIMITS: MediaLimits = { kinds: ['photo'], content_types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'], max_bytes: 10 * 1024 * 1024, daily_uploads: 20, max_per_post: 4, sizes: [320, 800, 1600] };
const READY: Media = {
  id: 'm1',
  kind: 'photo',
  status: 'ready',
  alt_text: 'A red wall',
  width: 1600,
  height: 1067,
  placeholder: '#aa3322',
  variants: [
    { width: 1600, height: 1067, url: 'https://img.test/photos/t/1600.webp' },
    { width: 320, height: 213, url: 'https://img.test/photos/t/320.webp' },
    { width: 800, height: 533, url: 'https://img.test/photos/t/800.webp' },
  ],
  failure_code: null,
};
const UPLOAD_URL = 'http://storage.test/put-here';
const CORS = { 'Access-Control-Allow-Origin': '*' };
const jpeg = (name = 'a.jpg', size = 1000) => new File([new Uint8Array(size)], name, { type: 'image/jpeg' });

beforeEach(() => setAccessToken('tok', 900));

function backend(opts: { statuses?: Media['status'][]; failure?: string; putStatus?: number[] } = {}) {
  const seen = { started: null as unknown, put: 0, completed: null as unknown };
  const statuses = [...(opts.statuses ?? ['processing', 'ready'])];
  const puts = [...(opts.putStatus ?? [200])];
  server.use(
    http.get(`${API}/v1/media/limits`, () => HttpResponse.json(LIMITS)),
    http.post(`${API}/v1/media/uploads`, async ({ request }) => {
      seen.started = await request.json();
      return HttpResponse.json({ id: 'm1', upload: { url: UPLOAD_URL, method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, expires_in: 600 }, max_bytes: LIMITS.max_bytes }, { status: 201 });
    }),
    // the browser asks the storage service for permission first (CORS); the real bucket is set up to say yes
    http.options(UPLOAD_URL, () => new HttpResponse(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': 'content-type' } })),
    http.put(UPLOAD_URL, () => (seen.put++, new HttpResponse(null, { status: puts.shift() ?? 200, headers: CORS }))),
    http.post(`${API}/v1/media/m1/complete`, async ({ request }) => ((seen.completed = await request.json()), HttpResponse.json({ ...READY, status: 'processing', variants: [] }, { status: 202 }))),
    http.get(`${API}/v1/media/m1`, () => {
      const st = statuses.length > 1 ? statuses.shift()! : statuses[0]!;
      return HttpResponse.json(st === 'ready' ? READY : { ...READY, status: st, variants: [], failure_code: st === 'failed' ? (opts.failure ?? 'not_an_image') : null });
    }),
  );
  return seen;
}

describe('Photo', () => {
  it('offers every size to the browser, reserves the space and shows a colour first', () => {
    render(<Photo media={READY} sizes="(min-width: 480px) 480px, 100vw" />);
    const img = screen.getByRole('img', { name: 'A red wall' });
    expect(img).toHaveAttribute('srcset', 'https://img.test/photos/t/320.webp 320w, https://img.test/photos/t/800.webp 800w, https://img.test/photos/t/1600.webp 1600w');
    expect(img).toHaveAttribute('sizes', '(min-width: 480px) 480px, 100vw');
    expect(img).toHaveAttribute('src', 'https://img.test/photos/t/800.webp');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('width', '1600');
    expect(img.closest('picture')!.parentElement).toHaveStyle({ aspectRatio: '1600 / 1067', backgroundColor: '#aa3322' });
    expect(document.querySelector('source')).toBeNull(); // photos from before AVIF: WebP only
  });

  it('offers the smaller AVIF copies first when every size has one', () => {
    const avif = { ...READY, variants: READY.variants.map((v) => ({ ...v, avif: v.url.replace('.webp', '.avif') })) };
    render(<Photo media={avif} sizes="50vw" />);
    const source = document.querySelector('source')!;
    expect(source).toHaveAttribute('type', 'image/avif');
    expect(source).toHaveAttribute('srcset', 'https://img.test/photos/t/320.avif 320w, https://img.test/photos/t/800.avif 800w, https://img.test/photos/t/1600.avif 1600w');
    expect(source).toHaveAttribute('sizes', '50vw');
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://img.test/photos/t/800.webp'); // and WebP for the rest
  });

  it('loads at once when asked, and lets the caller change or silence the description', () => {
    render(<Photo media={READY} eager alt="" />);
    const img = document.querySelector('img')!;
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img).toHaveAttribute('alt', '');
  });

  it('shows nothing for a photo that is not ready', () => {
    const { container } = render(<Photo media={{ ...READY, variants: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('uploading', () => {
  it('rejects files that are not photos before sending anything', () => {
    expect(checkFile(new File(['x'], 'a.gif', { type: 'image/gif' }), LIMITS)).toMatch(/JPEG, PNG, WebP or HEIC/);
    expect(checkFile(new File(['x'], 'a.svg', { type: 'image/svg+xml' }), LIMITS)).not.toBeNull();
    expect(checkFile(jpeg(), LIMITS)).toBeNull();
    expect(checkFile(new File(['x'], 'IMG_1.HEIC', { type: '' }), LIMITS)).toBeNull(); // some browsers give HEIC no type
  });

  it('goes through every step and ends with a ready photo', async () => {
    const seen = backend();
    const stages: string[] = [];
    const m = await uploadPhoto(jpeg('a.jpg', 4321), { limits: LIMITS, pollMs: 5, onProgress: (p) => stages.push(p.stage) });
    expect(m.status).toBe('ready');
    expect(seen.started).toEqual({ kind: 'photo', content_type: 'image/jpeg', size_bytes: 4321 });
    expect(seen.put).toBe(1);
    expect(seen.completed).toEqual({ alt_text: null });
    expect(new Set(stages)).toEqual(new Set(['preparing', 'uploading', 'processing']));
  });

  it('sends the description along', async () => {
    const seen = backend();
    await uploadPhoto(jpeg(), { limits: LIMITS, alt: 'A red wall', pollMs: 5 });
    expect(seen.completed).toEqual({ alt_text: 'A red wall' });
  });

  it('tries the upload again when the connection drops, then succeeds', async () => {
    const seen = backend({ putStatus: [503, 200] });
    await uploadPhoto(jpeg(), { limits: LIMITS, pollMs: 5 });
    expect(seen.put).toBe(2);
  });

  it('gives up after a few failed tries', async () => {
    const seen = backend({ putStatus: [503, 503, 503, 503] });
    await expect(uploadPhoto(jpeg(), { limits: LIMITS, pollMs: 5 })).rejects.toMatchObject({ code: 'upload_failed' });
    expect(seen.put).toBe(3);
  }, 15000);

  it('does not retry a refusal (403: the upload address is wrong or expired)', async () => {
    const seen = backend({ putStatus: [403] });
    await expect(uploadPhoto(jpeg(), { limits: LIMITS, pollMs: 5 })).rejects.toMatchObject({ status: 403 });
    expect(seen.put).toBe(1);
  });

  it('reports why the server refused the photo', async () => {
    backend({ statuses: ['processing', 'failed'], failure: 'too_many_pixels' });
    await expect(uploadPhoto(jpeg(), { limits: LIMITS, pollMs: 5 })).rejects.toMatchObject({ code: 'too_many_pixels' });
  });

  it('passes on the server\'s limits (daily cap)', async () => {
    server.use(http.post(`${API}/v1/media/uploads`, () => apiError(429, 'daily_upload_limit')));
    await expect(uploadPhoto(jpeg(), { limits: LIMITS })).rejects.toMatchObject({ code: 'daily_upload_limit' });
  });

  it('stops waiting when cancelled', async () => {
    backend({ statuses: ['processing'] });
    const ctl = new AbortController();
    const p = waitUntilReady('m1', ctl.signal, 5);
    setTimeout(() => ctl.abort(), 30);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('PhotoPicker', () => {
  function renderPicker(onReady = vi.fn()) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PhotoPicker onReady={onReady} />
      </QueryClientProvider>,
    );
    return onReady;
  }

  it('shows the finished photo after choosing one', async () => {
    backend({ statuses: ['ready'] });
    const onReady = renderPicker();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a photo' })).toBeEnabled());
    await userEvent.type(screen.getByLabelText(/Describe it/), 'A red wall');
    await userEvent.upload(screen.getByLabelText('Choose a photo'), jpeg());
    expect(await screen.findByRole('img', { name: 'A red wall' })).toBeInTheDocument();
    expect(onReady).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
  });

  it('explains a refused photo in plain words', async () => {
    backend({ statuses: ['failed'], failure: 'not_an_image' });
    renderPicker();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a photo' })).toBeEnabled());
    await userEvent.upload(screen.getByLabelText('Choose a photo'), jpeg());
    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn't look like a photo/);
  });
});
