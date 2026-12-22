import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, apiError, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { ownName, PhoneJournal } from '@/data/device/db';
import { dayOf, monthLabel } from './dates';

vi.mock('@/features/media/upload', () => ({
  uploadPhoto: vi.fn(async () => ({ id: 'm-new', status: 'ready' })),
}));

const ME = {
  id: 'u1',
  name: 'Quiet Fox',
  handle: '@quiet_fox',
  avatar: { kind: 'plain', bg: '#FFF1C7', top: '#1C8174', skin: '#C68B5E', hair: 'short', hair_colour: '#2B1D14' },
};
const KITO = { ...ME, id: 'u2', name: 'Kito', handle: '@kito' };

const media = (id: string, w = 1600, h = 1200) => ({
  id,
  kind: 'photo',
  status: 'ready',
  alt_text: null,
  width: w,
  height: h,
  placeholder: '#a3b18a',
  failure_code: null,
  variants: [
    {
      width: 320,
      height: Math.round((h * 320) / w),
      url: `https://img.test/${id}/320.webp`,
      avif: `https://img.test/${id}/320.avif`,
    },
    { width: 1600, height: h, url: `https://img.test/${id}/1600.webp`, avif: `https://img.test/${id}/1600.avif` },
  ],
});

type PhotoDto = {
  id: string;
  photo: ReturnType<typeof media>;
  words: string;
  private: boolean;
  taken_on: string;
  collections: string[];
  hearted: boolean;
  hearts: number | null;
  new_hearts: number | null;
};

const yearAgo = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return dayOf(d);
};

function photo(id: string, over: Partial<PhotoDto> = {}): PhotoDto {
  return {
    id,
    photo: media(`m-${id}`),
    words: '',
    private: false,
    taken_on: dayOf(),
    collections: [],
    hearted: false,
    hearts: 0,
    new_hearts: 0,
    ...over,
  };
}

function mine(calls: string[]) {
  let photos: PhotoDto[] = [
    photo('p1', { words: 'First cup before anyone is up' }),
    photo('p2', { hearts: 2, new_hearts: 1 }),
    photo('p3', { taken_on: yearAgo(), words: 'Kampala from the hill', collections: ['c1'] }),
  ];
  let collections = [{ id: 'c1', name: 'Kampala walks' }];
  const body = () => ({
    owner: ME,
    mine: true,
    photos,
    collections,
    new_hearts: photos.reduce((n, p) => n + (p.new_hearts ?? 0), 0),
  });
  return [
    ...signedInHandlers(),
    http.get(`${API}/v1/media/limits`, () =>
      HttpResponse.json({
        kinds: ['photo'],
        content_types: ['image/jpeg'],
        max_bytes: 15_000_000,
        daily_uploads: 60,
        max_per_post: 4,
        sizes: [320, 800, 1200, 1600],
      }),
    ),
    http.get(`${API}/v1/album`, () => HttpResponse.json(body())),
    http.post(`${API}/v1/album`, async ({ request }) => {
      const b = (await request.json()) as { media_id: string; private?: boolean; taken_on?: string };
      calls.push(`add ${b.media_id} ${b.private ? 'just me' : 'friends'} ${b.taken_on ?? ''}`);
      const p = photo(`n${photos.length}`, { private: !!b.private, taken_on: b.taken_on ?? dayOf() });
      photos = [p, ...photos];
      return HttpResponse.json(p, { status: 201 });
    }),
    http.patch(`${API}/v1/album/:id`, async ({ params, request }) => {
      const b = (await request.json()) as Partial<PhotoDto>;
      calls.push(`edit ${String(params.id)} ${JSON.stringify(b)}`);
      photos = photos.map((p) => (p.id === params.id ? { ...p, ...b } : p));
      return HttpResponse.json(photos.find((p) => p.id === params.id));
    }),
    http.delete(`${API}/v1/album/:id`, ({ params }) => {
      calls.push(`delete ${String(params.id)}`);
      photos = photos.filter((p) => p.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${API}/v1/album/:id/hearts`, ({ params }) => {
      calls.push(`hearts ${String(params.id)}`);
      photos = photos.map((p) => (p.id === params.id ? { ...p, new_hearts: 0 } : p));
      return HttpResponse.json({ people: [KITO] });
    }),
    http.post(`${API}/v1/album/collections`, async ({ request }) => {
      const { name } = (await request.json()) as { name: string };
      calls.push(`collection ${name}`);
      const c = { id: `c${collections.length + 1}`, name };
      collections = [...collections, c];
      return HttpResponse.json(c, { status: 201 });
    }),
  ];
}

describe('your album', () => {
  const old = new PhoneJournal(ownName('u1'));
  afterEach(() => old.album.clear());

  it('shows even squares by month, remembers a year ago, and opens the whole photo', async () => {
    const calls: string[] = [];
    server.use(...mine(calls));
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    expect(await screen.findByRole('heading', { name: 'Your journal' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Your profile' })).toHaveAttribute('href', '/profile?tab=album');
    // a year ago today
    const memory = screen.getByRole('region', { name: 'On this day' });
    expect(within(memory).getByText('a year ago today')).toBeInTheDocument();
    // months, newest first; squares carry the AVIF copy first
    const month = screen.getByRole('region', { name: monthLabel(dayOf()) });
    const squares = within(month).getAllByRole('button', { name: /^Photo from/ });
    expect(squares).toHaveLength(2);
    expect(squares[0]!.querySelector('source[type="image/avif"]')?.getAttribute('srcset')).toContain('320.avif 320w');
    expect(within(squares[1]!).getByRole('img', { name: 'New hearts' })).toBeInTheDocument();

    // open: the whole photo, its date, its words
    await user.click(squares[0]!);
    const viewer = await screen.findByRole('dialog', { name: /Photo 1 of 3/ });
    expect(within(viewer).getByRole('img')).toHaveClass('object-contain');
    expect(within(viewer).getByText('First cup before anyone is up')).toBeInTheDocument();

    // who hearted the second one
    await user.click(within(viewer).getByRole('button', { name: 'Next photo' }));
    await user.click(within(viewer).getByRole('button', { name: /2 hearts, 1 new\. See who/ }));
    const hearts = await screen.findByRole('dialog', { name: 'Hearts on this photo' });
    expect(await within(hearts).findByText('Kito')).toBeInTheDocument();
    expect(calls).toContain('hearts p2');
  });

  it('adds words, keeps a photo just for you, collects it and deletes it after asking', async () => {
    const calls: string[] = [];
    server.use(...mine(calls));
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    const month = await screen.findByRole('region', { name: monthLabel(dayOf()) });
    await user.click(within(month).getAllByRole('button', { name: /^Photo from/ })[1]!);
    const viewer = await screen.findByRole('dialog', { name: /Photo 2 of 3/ });

    await user.click(within(viewer).getByRole('button', { name: '+ Add a few words' }));
    await user.type(within(viewer).getByRole('textbox', { name: 'A few words about this photo' }), 'Rain on the roof');
    await user.click(within(viewer).getByRole('button', { name: 'Keep' }));
    expect(await within(viewer).findByText('Rain on the roof')).toBeInTheDocument();

    await user.click(within(viewer).getByRole('button', { name: 'Make it just me' }));
    expect(await within(viewer).findByRole('button', { name: 'Share with friends' })).toBeInTheDocument();

    await user.click(within(viewer).getByRole('button', { name: 'Put it in a collection' }));
    const collect = await screen.findByRole('dialog', { name: 'Put it in a collection' });
    await user.type(within(collect).getByRole('textbox', { name: 'Name a new collection' }), 'Rainy days');
    await user.click(within(collect).getByRole('button', { name: 'Make it' }));
    expect(await within(collect).findByRole('button', { name: /Rainy days/, pressed: true })).toBeInTheDocument();
    await user.click(within(collect).getByRole('button', { name: /Kampala walks/ }));
    await waitFor(() => expect(calls.at(-1)).toBe('edit p2 {"collections":["c2","c1"]}'));
    await user.keyboard('{Escape}');

    await user.click(within(viewer).getByRole('button', { name: 'Delete' }));
    const ask = await screen.findByRole('dialog', { name: 'Delete this photo?' });
    await user.click(within(ask).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls).toContain('delete p2'));
    expect(calls).toEqual(
      expect.arrayContaining([
        'edit p2 {"words":"Rain on the roof"}',
        'edit p2 {"private":true}',
        'collection Rainy days',
      ]),
    );
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Photo from/ })).toHaveLength(2));
  });

  it('puts pictures kept on this phone in the album as just me, only when asked', async () => {
    const calls: string[] = [];
    server.use(...mine(calls));
    await old.album.add({ id: 'p1', date: Date.now(), blob: new Blob(['x'], { type: 'image/jpeg' }), w: 10, h: 10 });
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    const card = await screen.findByRole('region', { name: 'Pictures still only on this phone' });
    expect(calls.filter((c) => c.startsWith('add'))).toEqual([]); // nothing leaves until you say so
    await user.click(within(card).getByRole('button', { name: 'Put it in my album' }));
    await waitFor(() => expect(calls.filter((c) => c.startsWith('add'))).toEqual([`add m-new just me ${dayOf()}`]));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Pictures still only on this phone' })).not.toBeInTheDocument(),
    );
    expect(await old.album.count()).toBe(0);
  });

  it('shows your profile as your friends see it, and you can still change your photos there', async () => {
    server.use(
      http.get(`${API}/v1/album`, () =>
        HttpResponse.json({
          owner: ME,
          mine: true,
          photos: [photo('p1', { private: true, words: 'Kept to myself' }), photo('p2', { words: 'Shared one' })],
          collections: [],
          new_hearts: 0,
        }),
      ),
      ...mine([]),
    );
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    await user.click(await screen.findByRole('link', { name: 'Your profile' }));
    expect(await screen.findByRole('heading', { name: 'Your profile' })).toBeInTheDocument();
    expect(await screen.findByText('Quiet Fox')).toBeInTheDocument();
    expect(screen.getByText('@quiet_fox')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Album', pressed: true })).toBeInTheDocument();
    const squares = await screen.findAllByRole('button', { name: /^Photo from/ });
    expect(squares).toHaveLength(1);
    expect(squares[0]).toHaveAccessibleName(/Shared one/);
    await user.click(squares[0]!);
    const viewer = await screen.findByRole('dialog', { name: /Photo 1 of 1/ });
    expect(within(viewer).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add photos' })).not.toBeInTheDocument();
  });

  it('press and hold a photo for quick options, and delete a collection', async () => {
    const calls: string[] = [];
    server.use(
      http.delete(`${API}/v1/album/p2`, () => {
        calls.push('remove p2');
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`${API}/v1/album/collections/c1`, () => {
        calls.push('remove c1');
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(`${API}/v1/album`, () =>
        HttpResponse.json({
          owner: ME,
          mine: true,
          photos: [photo('p1', { collections: ['c1'] }), photo('p2', { words: 'Hold me' })],
          collections: [{ id: 'c1', name: 'Kampala walks', shared: false }],
          new_hearts: 0,
        }),
      ),
      ...mine([]),
    );
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    const square = await screen.findByRole('button', { name: /Hold me/ });
    fireEvent.contextMenu(square);
    const menu = await screen.findByRole('dialog', { name: /Photo from|\d/ });
    expect(within(menu).getByRole('button', { name: 'Put it in a collection' })).toBeInTheDocument();
    await user.click(within(menu).getByRole('button', { name: 'Delete' }));
    const ask = await screen.findByRole('dialog', { name: 'Delete this photo?' });
    await user.click(within(ask).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls).toEqual(['remove p2']));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Hold me/ })).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /^Kampala walks/ }));
    const pop = await screen.findByRole('dialog', { name: 'Kampala walks' });
    await user.click(within(pop).getByRole('button', { name: 'Delete' }));
    const sure = await screen.findByRole('dialog', { name: 'Delete Kampala walks?' });
    await user.type(within(sure).getByRole('textbox', { name: /Type Kampala walks to delete it/ }), 'kampala walks');
    await user.click(within(sure).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls).toEqual(['remove p2', 'remove c1']));
    expect(screen.queryByRole('button', { name: /^Kampala walks/ })).not.toBeInTheDocument();
  });

  it('lives in your journal: the old address leads there, and the journal remembers it', async () => {
    server.use(...mine([]));
    const { router } = renderApp('/album');
    await waitFor(() => expect(router.state.location.search).toEqual({ tab: 'album' }));
    expect(router.state.location.pathname).toBe('/journal');
    expect(await screen.findByRole('button', { name: 'Album', pressed: true })).toBeInTheDocument();
    await router.navigate({ to: '/journal' }); // no tab asked for: where you left off
    expect(await screen.findByRole('button', { name: 'Album', pressed: true })).toBeInTheDocument();
  });
});

describe('a profile', () => {
  it('shows a friend’s album and takes a private heart', async () => {
    const calls: string[] = [];
    server.use(
      ...signedInHandlers(),
      http.get(`${API}/v1/people/kito/album`, () =>
        HttpResponse.json({
          owner: KITO,
          mine: false,
          photos: [photo('k1', { hearts: null, new_hearts: null, words: 'Lake day' })],
          collections: [],
          new_hearts: null,
        }),
      ),
      http.put(`${API}/v1/album/k1/heart`, () => {
        calls.push('heart');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/album/kito'); // the old address
    await waitFor(() => expect(router.state.location.pathname).toBe('/people/kito'));
    expect(await screen.findByRole('heading', { name: 'Kito' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add photos' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /^Photo from .*Lake day/ }));
    const viewer = await screen.findByRole('dialog', { name: /Photo 1 of 1/ });
    expect(within(viewer).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await user.click(within(viewer).getByRole('button', { name: 'Leave a heart' }));
    expect(await within(viewer).findByRole('button', { name: 'Leave a heart', pressed: true })).toBeInTheDocument();
    expect(calls).toEqual(['heart']);
  });

  it('shows their posts from the spaces you share', async () => {
    server.use(
      ...signedInHandlers(),
      http.get(`${API}/v1/people/ruth/album`, () => apiError(403, 'not_friends')),
    );
    const user = userEvent.setup();
    renderApp('/people/ruth');
    expect(await screen.findByRole('heading', { name: 'Ruth' })).toBeInTheDocument();
    // posts come first
    expect(screen.getByRole('button', { name: 'Posts', pressed: true })).toBeInTheDocument();
    expect(await screen.findByText(/The first flower on the plant/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Album' }));
    expect(await screen.findByText('Only friends see each other’s albums.')).toBeInTheDocument();
  });

  it('shares a whole collection at once', async () => {
    const calls: string[] = [];
    server.use(
      http.patch(`${API}/v1/album/collections/c1`, async ({ request }) => {
        calls.push(JSON.stringify(await request.json()));
        return HttpResponse.json({ id: 'c1', name: 'Kampala walks', shared: true });
      }),
      ...mine(calls),
    );
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    await user.click(await screen.findByRole('button', { name: /^Kampala walks/ }));
    const pop = await screen.findByRole('dialog', { name: 'Kampala walks' });
    await user.click(within(pop).getByRole('button', { name: 'Share with friends' }));
    expect(await screen.findByText('Kampala walks is shared with your friends.')).toBeInTheDocument();
    expect(calls).toContain('{"shared":true}');
    expect(within(pop).getByRole('button', { name: 'Make it just me' })).toBeInTheDocument();
    expect(within(pop).getByText(/Shared with friends/)).toBeInTheDocument();
  });

  it('a collection’s pop-up: see its photos, rename it, add photos from the album', async () => {
    const calls: string[] = [];
    let collections = [{ id: 'c1', name: 'Kampala walks', shared: false }];
    let photos = [photo('p1', { collections: ['c1'], words: 'In it' }), photo('p2', { words: 'Not yet' })];
    server.use(
      http.get(`${API}/v1/album`, () =>
        HttpResponse.json({ owner: ME, mine: true, photos, collections, new_hearts: 0 }),
      ),
      http.patch(`${API}/v1/album/collections/c1`, async ({ request }) => {
        const body = (await request.json()) as { name: string };
        calls.push(`rename ${body.name}`);
        collections = [{ ...collections[0]!, name: body.name }];
        return HttpResponse.json(collections[0]);
      }),
      http.patch(`${API}/v1/album/p2`, async ({ request }) => {
        calls.push(`edit p2 ${JSON.stringify(await request.json())}`);
        photos = [photos[0]!, { ...photos[1]!, collections: ['c1'] }];
        return HttpResponse.json(photos[1]);
      }),
      ...mine([]),
    );
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    await user.click(await screen.findByRole('button', { name: /^Kampala walks/ }));
    let pop = await screen.findByRole('dialog', { name: 'Kampala walks' });
    expect(within(pop).getByText(/1 photo · Just me/)).toBeInTheDocument();

    await user.click(within(pop).getByRole('button', { name: 'See its photos' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Photo from .*Not yet/ })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: /^Photo from .*In it/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Kampala walks/ }));
    pop = await screen.findByRole('dialog', { name: 'Kampala walks' });
    await user.click(within(pop).getByRole('button', { name: 'Rename' }));
    const rename = await screen.findByRole('dialog', { name: 'Rename' });
    const box = within(rename).getByRole('textbox', { name: 'Collection name' });
    await user.clear(box);
    await user.type(box, 'Sunday walks');
    await user.click(within(rename).getByRole('button', { name: 'Keep' }));
    pop = await screen.findByRole('dialog', { name: 'Sunday walks' });
    expect(calls).toEqual(['rename Sunday walks']);

    await user.click(within(pop).getByRole('button', { name: 'Add photos' }));
    const add = await screen.findByRole('dialog', { name: 'Add to Sunday walks' });
    expect(within(add).queryByRole('button', { name: /In it/ })).not.toBeInTheDocument();
    await user.click(within(add).getByRole('button', { name: /Not yet/ }));
    await user.click(within(add).getByRole('button', { name: 'Add 1' }));
    await waitFor(() => expect(calls).toEqual(['rename Sunday walks', 'edit p2 {"collections":["c1"]}']));
    expect(await screen.findByRole('button', { name: /^Photo from .*Not yet/ })).toBeInTheDocument();
  });

  it('each of your photos has a ⋮ for quick options', async () => {
    const calls: string[] = [];
    server.use(
      http.get(`${API}/v1/album`, () =>
        HttpResponse.json({
          owner: ME,
          mine: true,
          photos: [photo('p2', { words: 'Dots', private: true })],
          collections: [],
          new_hearts: 0,
        }),
      ),
      http.patch(`${API}/v1/album/p2`, async ({ request }) => {
        calls.push(JSON.stringify(await request.json()));
        return HttpResponse.json(photo('p2', { words: 'Dots', private: false }));
      }),
      ...mine([]),
    );
    const user = userEvent.setup();
    renderApp('/journal?tab=album');
    await user.click(await screen.findByRole('button', { name: /^More for the photo from/ }));
    const menu = await screen.findByRole('dialog');
    expect(within(menu).queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Put it in a collection' })).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    await user.click(within(menu).getByRole('button', { name: 'Share with friends' }));
    await waitFor(() => expect(calls).toEqual(['{"private":false}']));
  });
});

describe('an album with nothing to show', () => {
  const album = (photos: PhotoDto[], isMine = true, collections: { id: string; name: string }[] = []) => [
    ...signedInHandlers(),
    http.get(`${API}/v1/album`, () =>
      HttpResponse.json({ owner: ME, mine: isMine, photos, collections, new_hearts: 0 }),
    ),
    http.get(`${API}/v1/people/:id/album`, () =>
      HttpResponse.json({ owner: KITO, mine: false, photos: [], collections: [], new_hearts: 0 }),
    ),
  ];
  it('yours: add the first photo; or share some, when they are all just for you', async () => {
    server.use(...album([]));
    const first = renderApp('/profile?tab=album');
    expect(await screen.findByRole('button', { name: 'Add photos' })).toBeInTheDocument();
    first.unmount();
    server.use(...album([photo('p1', { private: true })]));
    renderApp('/profile?tab=album');
    expect(await screen.findByRole('link', { name: 'Choose some to share' })).toBeInTheDocument();
  });
  it('a friend’s: write to them', async () => {
    server.use(...album([]));
    renderApp('/people/kito?tab=album');
    expect(await screen.findByRole('link', { name: 'Write to Kito' })).toBeInTheDocument();
  });
});
