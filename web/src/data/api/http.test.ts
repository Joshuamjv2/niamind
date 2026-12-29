import { START_FACE } from '@/ui/face';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, USER, apiError, signedInHandlers } from '@/test/api';
import { useAuth } from '@/features/auth/store';
import { clock } from './clock';
import { ago, httpApi } from './http';
import { errorCode } from './index';

const person = (id: string, name = 'Amara') => ({ id, name, handle: `@${name.toLowerCase()}`, avatar: START_FACE });
const postDto = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  space_id: 'night-owls',
  author: person('u-amara'),
  kind: 'words',
  text: 'Long night.',
  words: { bg: '#F5C242', fg: null, font: 'hand', size: 'small', align: 'left' },
  list: null,
  voice: null,
  mood: null,
  mine: false,
  private: false,
  liked: true,
  comment_count: 2,
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  ...over,
});

beforeEach(() => {
  server.use(...signedInHandlers());
  useAuth.setState({ status: 'signedIn', user: USER, accessToken: 'tok' } as never);
});

describe('the HTTP client', () => {
  it('turns a post into the app’s shape, and your own id into "me"', async () => {
    let url = '';
    server.use(
      http.get(`${API}/v1/feed`, ({ request }) => {
        url = request.url;
        return HttpResponse.json([
          postDto(),
          postDto({
            id: 'p2',
            author: person(USER.id, 'You'),
            mine: true,
            words: null,
            kind: 'list',
            list: { title: 'Wins', items: ['Slept'] },
          }),
        ]);
      }),
    );
    const [a, b] = await httpApi.feed(undefined, ['animals', 'new-city']);
    expect(new URL(url).searchParams.get('muted')).toBe('animals,new-city');
    expect(a).toMatchObject({
      id: 'p1',
      spaceId: 'night-owls',
      authorId: 'u-amara',
      liked: true,
      commentCount: 2,
      ago: '5 min ago',
      words: { bg: '#F5C242', font: 'hand' },
    });
    expect(a!.words).not.toHaveProperty('fg');
    expect(a).not.toHaveProperty('mood');
    expect(b).toMatchObject({ authorId: 'me', author: { id: 'me' }, mine: true, list: { title: 'Wins' } });
  });

  it('sends a new post the way the server wants it', async () => {
    let body: unknown;
    server.use(
      http.post(`${API}/v1/posts`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: 'new' }, { status: 201 });
      }),
    );
    expect(await httpApi.createPost({ spaceId: 'night-owls', kind: 'list', list: { title: 'T', items: ['a'] } })).toBe(
      'new',
    );
    expect(body).toEqual({ space_id: 'night-owls', kind: 'list', text: '', list: { title: 'T', items: ['a'] } });
  });

  it('a missing post is null, other failures keep their code', async () => {
    server.use(http.get(`${API}/v1/posts/gone`, () => apiError(404, 'not_found')));
    expect(await httpApi.post('gone')).toBeNull();
    server.use(http.post(`${API}/v1/spaces/x/join`, () => apiError(409, 'space_cap')));
    const e = await httpApi.joinSpace('x').catch((err: unknown) => err);
    expect(errorCode(e)).toBe('space_cap');
  });

  it('maps your posts with their private likers and comments with replies', async () => {
    server.use(
      http.get(`${API}/v1/me/posts`, () =>
        HttpResponse.json([
          {
            ...postDto({ author: person(USER.id), mine: true }),
            likers: [person('u-sam', 'Sam')],
            new_likes: 1,
            new_comments: 0,
          },
        ]),
      ),
      http.get(`${API}/v1/posts/p1/comments`, () =>
        HttpResponse.json({
          comments: [
            {
              id: 'c1',
              post_id: 'p1',
              author: person(USER.id),
              text: 'hi',
              parent: null,
              created_at: new Date().toISOString(),
            },
            {
              id: 'c2',
              post_id: 'p1',
              author: person('u-sam', 'Sam'),
              text: 'yo',
              parent: 'c1',
              created_at: new Date().toISOString(),
            },
          ],
        }),
      ),
    );
    const [mine] = await httpApi.myPosts();
    expect(mine).toMatchObject({ authorId: 'me', likers: [{ name: 'Sam' }], newLikes: 1, newComments: 0 });
    const { comments } = await httpApi.comments('p1');
    expect(comments.map((c) => [c.authorId, c.parent ?? null])).toEqual([
      ['me', null],
      ['u-sam', 'c1'],
    ]);
  });

  it('spaces: why one wasn’t approved comes along', async () => {
    server.use(
      http.get(`${API}/v1/spaces/discover`, () =>
        HttpResponse.json([
          {
            id: 'slow-mornings',
            title: 'Slow mornings',
            initial: 'S',
            colour: '#FFF1C7',
            about: 'Coffee.',
            status: 'declined',
            no: { reason: 'name', words: '' },
            joined: true,
            mine: true,
            live: false,
            fresh: false,
          },
          {
            id: 'animals',
            title: 'Animals',
            initial: 'A',
            colour: '#F3E6CF',
            about: '',
            status: 'open',
            joined: false,
            mine: false,
            live: false,
            fresh: false,
          },
        ]),
      ),
    );
    const [mine, open] = await httpApi.findSpaces('');
    expect(mine).toMatchObject({ status: 'declined', no: { reason: 'name' }, canDelete: true });
    expect(open).not.toHaveProperty('no');
  });

  it('like counts reach the app only for your own posts', async () => {
    server.use(
      http.get(`${API}/v1/feed`, () =>
        HttpResponse.json([
          postDto({ like_count: null }),
          postDto({ id: 'p2', mine: true, author: person(USER.id), like_count: 3 }),
        ]),
      ),
    );
    const [theirs, mine] = await httpApi.feed(undefined, []);
    expect(theirs).not.toHaveProperty('likeCount');
    expect(mine).toMatchObject({ likeCount: 3 });
  });

  it('maps rooms and a room view; your messages are yours, a gone room is null', async () => {
    const later = new Date();
    later.setHours(21, 0, 0, 0);
    const roomDto = (over: Record<string, unknown> = {}) => ({
      id: 'r1',
      space_id: 'night-owls',
      title: 'Late',
      topic: 'slow',
      hosts: [person(USER.id, 'You')],
      cap: 8,
      here: 2,
      faces: [person('u-sam', 'Sam')],
      starts_at: null,
      going: false,
      in_line: false,
      closing: false,
      space_name: 'Night owls',
      ends_at: '2026-12-16T20:30:00Z',
      ...over,
    });
    const msg = {
      id: 'm1',
      author: person(USER.id),
      text: 'hi',
      voice: { ref: 'device:a', secs: 3 },
      pinned: false,
      suggested: true,
      at: new Date(1000).toISOString(),
    };
    let opened: unknown;
    server.use(
      http.get(`${API}/v1/rooms`, () =>
        HttpResponse.json([roomDto(), roomDto({ id: 'r2', starts_at: later.toISOString(), going: true })]),
      ),
      http.get(`${API}/v1/rooms/r1`, () =>
        HttpResponse.json({
          room: roomDto(),
          joined: true,
          speaking: true,
          is_host: true,
          messages: [msg],
          pins: [],
          notes: [{ id: 'n1', author: person('u-sam', 'Sam'), text: 'breathe' }],
          pin_requests: [msg],
        }),
      ),
      http.get(`${API}/v1/rooms/gone`, () => apiError(404, 'not_found')),
      http.post(`${API}/v1/rooms`, async ({ request }) => {
        opened = await request.json();
        return HttpResponse.json({ id: 'r9' }, { status: 201 });
      }),
      http.post(`${API}/v1/rooms/r1/join`, () => apiError(409, 'full')),
      http.patch(`${API}/v1/me/room`, () => HttpResponse.json({ cap: 6 })),
      http.post(`${API}/v1/rooms/r2/going`, () => HttpResponse.json({ on: false })),
      http.post(`${API}/v1/me/room/more-time`, async ({ request }) =>
        HttpResponse.json({
          ends_at: ((await request.json()) as { minutes: number }).minutes === 30 ? '2026-12-16T21:00:00Z' : 'x',
        }),
      ),
    );
    const [now, soon] = await httpApi.rooms();
    expect(now).toMatchObject({
      id: 'r1',
      spaceId: 'night-owls',
      hosts: [{ id: 'me' }],
      inLine: false,
      spaceName: 'Night owls',
      endsAt: Date.parse('2026-12-16T20:30:00Z'),
    });
    expect((await httpApi.moreRoomTime(30)).endsAt).toBe(Date.parse('2026-12-16T21:00:00Z'));
    expect(now).not.toHaveProperty('startsAt');
    expect(soon).toMatchObject({ startsAt: '9 pm', going: true });
    const v = await httpApi.roomView('r1');
    expect(v).toMatchObject({
      isHost: true,
      speaking: true,
      messages: [{ author: { id: 'me' }, at: 1000, suggested: true, voice: { secs: 3 } }],
      notes: [{ text: 'breathe' }],
    });
    expect(v!.pinRequests).toHaveLength(1);
    expect(await httpApi.roomView('gone')).toBeNull();
    expect(await httpApi.openRoom({ title: 'T', topic: '', spaceId: 'night-owls', cap: 6 })).toBe('r9');
    expect(opened).toEqual({
      space_id: 'night-owls',
      title: 'T',
      topic: '',
      cap: 6,
      minutes: 60,
      host_approves_time: false,
      knock: true,
    });
    expect(errorCode(await httpApi.joinRoom('r1').catch((e: unknown) => e))).toBe('full');
    expect(await httpApi.setRoomCap(2)).toBe(6);
    expect(await httpApi.toggleGoing('r2')).toBe(false);
  });
});

describe('clock', () => {
  it('shows a time today, and the day otherwise', () => {
    const now = new Date(2026, 11, 10, 12);
    expect(clock(new Date(2026, 11, 10, 21).toISOString(), now)).toBe('9 pm');
    expect(clock(new Date(2026, 11, 10, 9, 30).toISOString(), now)).toBe('9:30 am');
    expect(clock(new Date(2026, 11, 12, 0).toISOString(), now)).toBe('Sat 12 am');
    expect(clock(new Date(2026, 11, 11, 19, 30).toISOString(), now)).toBe('tomorrow 7:30 pm');
  });
});

describe('ago', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  it.each([
    ['2026-12-10T11:59:30Z', 'just now'],
    ['2026-12-10T11:48:00Z', '12 min ago'],
    ['2026-12-10T09:00:00Z', '3 h ago'],
    ['2026-12-09T08:00:00Z', 'Yesterday'],
    ['2026-12-06T12:00:00Z', '4 days ago'],
  ])('%s → %s', (iso, want) => expect(ago(iso, now)).toBe(want));
});
