import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Media } from '@/data/api/dto';
import { ComposePhotos } from './ComposePhotos';
import { Photos } from '@/features/feed/PostBody';

const photo = (id: string, width = 1200, height = 900): Media => ({
  id,
  kind: 'photo',
  status: 'ready',
  alt_text: null,
  width,
  height,
  placeholder: '#ccbbaa',
  failure_code: null,
  variants: [
    { width: 320, height: 240, url: `https://media.test/${id}/320.webp` },
    { width: 800, height: 600, url: `https://media.test/${id}/800.webp` },
  ],
});

const removed: string[] = [];
vi.mock('@/data/api/media', () => ({
  mediaApi: {
    limits: async () => ({
      kinds: ['photo'],
      content_types: ['image/jpeg', 'image/png'],
      max_bytes: 10_000_000,
      daily_uploads: 20,
      max_per_post: 2,
      sizes: [320, 800],
    }),
    remove: async (id: string) => void removed.push(id),
    describe: async (id: string, alt: string | null) => ({ ...photo(id), alt_text: alt }),
  },
}));
let n = 0;
vi.mock('./upload', () => ({ uploadPhoto: async () => photo(`m${++n}`) }));

function Harness() {
  const [v, setV] = useState<Media[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <ComposePhotos value={v} onChange={setV} onBusy={setBusy} />
      <output data-testid="ids">{v.map((m) => m.id).join(',')}</output>
      <output data-testid="alts">{v.map((m) => m.alt_text ?? '-').join('|')}</output>
      <output data-testid="busy">{String(busy)}</output>
    </>
  );
}

const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

describe('photos in the composer', () => {
  it('uploads picked photos in order, stops at the limit, and lets you take one out', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Harness />
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: 'Photos' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.upload(screen.getByLabelText('Choose photos'), [file('a.jpg'), file('b.jpg'), file('c.jpg')]);
    await waitFor(() => expect(screen.getByTestId('ids')).toHaveTextContent('m1,m2'));
    expect(screen.getByRole('alert')).toHaveTextContent('up to 2 photos');
    expect(screen.getByRole('button', { name: 'Add more' })).toBeDisabled();
    expect(screen.getByTestId('busy')).toHaveTextContent('false');

    await userEvent.click(screen.getByRole('button', { name: 'Remove photo 1' }));
    expect(screen.getByTestId('ids')).toHaveTextContent(/^m2$/);
    expect(removed).toEqual(['m1']);
  });
});

describe('describing a photo', () => {
  it('each photo can be described for people who cannot see it', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Harness />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Photos' })).toBeEnabled());
    await userEvent.upload(screen.getByLabelText('Choose photos'), [file('a.jpg')]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Add a description to photo 1, for people who can’t see it' }),
    );
    await userEvent.type(screen.getByLabelText('Describe photo 1 for people who can’t see it'), 'Tea on a windowsill');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByTestId('alts')).toHaveTextContent('Tea on a windowsill'));
    expect(screen.getByRole('button', { name: /Photo 1 description: Tea on a windowsill/ })).toHaveTextContent('ALT ✓');
  });
});

describe('photos in a post', () => {
  it('lets the browser pick a size, and keeps the space while loading', () => {
    render(<Photos photos={[photo('one', 1000, 2000)]} />);
    const img = document.querySelector('img')!;
    expect(img).toHaveAttribute('srcset', 'https://media.test/one/320.webp 320w, https://media.test/one/800.webp 800w');
    expect(img.closest('picture')!.parentElement).toHaveStyle({ aspectRatio: '4 / 5' }); // very tall photos are trimmed
  });

  it('three photos put the first across the top', () => {
    render(<Photos photos={[photo('a'), photo('b'), photo('c')]} />);
    const frames = [...document.querySelectorAll('img')].map((i) => i.closest('picture')!.parentElement!);
    expect(frames[0]!.parentElement).toHaveClass('col-span-2');
    expect(frames[1]).toHaveStyle({ aspectRatio: '1 / 1' });
  });
});
