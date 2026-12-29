/** Spaces, search, topics and interests, on the pretend server. */
import { ApiError } from '@/data/http/errors';
import { PEOPLE } from '@/mocks/data';
import { SPACE_ABOUT_MIN, SPACE_CAP, type CreateSpaceInput, type UpdateSpaceInput } from '../types';
import type { AskOptions, JoinOptions, Person, Post, Space } from '../types';
import { MOCK_TOPICS, db, wait, person, withState } from './state';

export const spacesMock = {
  /** The open spaces you are in. */
  spaces: (): Promise<Space[]> => wait(db.spaces.filter((s) => s.joined && s.status === 'open')),
  space: async (id: string): Promise<Space> => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new ApiError(404, 'not_found', 'We could not find that space.');
    return wait({ ...s }, 40);
  },
  searchSpaces: (q: string): Promise<Space[]> => {
    const t = q.trim().toLowerCase();
    return wait(
      t
        ? db.spaces
            .filter((s) => s.title.toLowerCase().includes(t) || s.about.toLowerCase().includes(t))
            .sort((a, b) => Number(!!b.joined) - Number(!!a.joined))
            .map((s) => ({ ...s }))
        : [],
    );
  },
  findPeople: (q: string): Promise<Person[]> => {
    const t = q.trim().replace(/^@/, '').toLowerCase();
    return wait(
      t
        ? PEOPLE.filter((p) => p.name.toLowerCase().includes(t) || p.handle.toLowerCase().includes(t)).slice(0, 20)
        : [],
    );
  },
  closePeople: (): Promise<Person[]> => wait(db.friends.slice(0, 6).map(person)),
  searchPosts: (q: string): Promise<Post[]> => {
    const t = q.trim().toLowerCase();
    return wait(
      t.length < 2
        ? []
        : db.posts
            .filter((p) => !p.private && (p.text ?? '').toLowerCase().includes(t))
            .slice(0, 20)
            .map(withState),
    );
  },
  spacesForYou: (): Promise<Space[]> =>
    wait(
      db.spaces
        .filter((s) => !s.joined)
        .slice(0, 8)
        .map((s) => ({ ...s })),
    ),
  topics: () => wait(MOCK_TOPICS),
  interests: () => wait({ topics: [...db.interests.topics], own: [...db.interests.own] }),
  setInterests: (topics: string[], own?: string[]) => {
    db.interests = { topics: [...topics], own: own ? [...own] : db.interests.own };
    return wait({ topics: [...db.interests.topics], own: [...db.interests.own] });
  },
  findSpaces: (q = ''): Promise<Space[]> => {
    const t = q.trim().toLowerCase();
    return wait(
      db.spaces
        .filter((s) => !(s.joined && s.status === 'open'))
        .filter((s) => !t || `${s.title} ${s.about}`.toLowerCase().includes(t))
        .sort(
          (a, b) =>
            Number(!a.mine) - Number(!b.mine) ||
            Number(!a.joined) - Number(!b.joined) ||
            a.title.localeCompare(b.title),
        ),
    );
  },
  joinSpace: async (id: string, { agreeRules, shown }: JoinOptions = {}) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    if (s.joined) return wait(s.status, 20);
    if (s.private && !s.invited && !s.mine) throw new Error('ask_first');
    if (s.rules?.length && !agreeRules) throw new Error('rules_unagreed');
    if (s.status === 'open' && db.spaces.filter((x) => x.joined && x.status === 'open').length >= SPACE_CAP)
      throw new Error('space_cap');
    s.joined = true;
    if (shown) s.shown = true;
    return wait(s.status, 60);
  },
  askToJoin: async (id: string, { agreeRules }: AskOptions) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s?.private) throw new Error('not_found');
    if (s.rules?.length && !agreeRules) throw new Error('rules_unagreed');
    s.asked = 'waiting';
    return wait(true, 40);
  },
  takeBackAsk: async (id: string) => {
    delete db.spaces.find((x) => x.id === id)?.asked;
    return wait(true, 40);
  },
  answerAsks: async (id: string, people: string[], _yes: boolean) => {
    const s = db.spaces.find((x) => x.id === id);
    if (s?.wantsIn) s.wantsIn = s.wantsIn.filter((w) => !people.includes(w.person.id));
    return wait(true, 40);
  },
  friendsIn: async (id: string) => wait((db.spaces.find((s) => s.id === id)?.known ?? []).map((k) => k.person)),
  showMeIn: async (id: string, on: boolean) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s?.joined) throw new Error('not_found');
    s.shown = on;
    return wait(true, 40);
  },
  leaveSpace: async (id: string) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s?.joined) return wait(true, 20);
    if (s.mine && s.status !== 'open') throw new Error('starter');
    s.joined = false;
    return wait(true, 60);
  },
  /** A new space waits for the team, with you in it. */
  createSpace: async (input: CreateSpaceInput) => {
    const title = input.title.trim();
    if (title.length < 3) throw new Error('title_short');
    if (db.spaces.some((s) => s.title.toLowerCase() === title.toLowerCase())) throw new Error('title_taken');
    db.nextId += 1;
    const id = 's' + db.nextId;
    if (input.about.trim().length < SPACE_ABOUT_MIN) throw new Error('about_short');
    db.spaces.push({
      id,
      title,
      initial: input.ours ? '' : (input.mark ?? title[0]!.toUpperCase()),
      colour: input.colour,
      about: input.about.trim(),
      status: 'waiting',
      ...(input.private ? { private: true } : {}),
      joined: true,
      mine: true,
      live: false,
      activity: '',
      rules: input.rules ?? [],
      cover: null,
      photos: [],
      canEdit: true,
      canDelete: true,
      topics: input.topics ?? [],
      ownTopics: input.own_topics ?? [],
    });
    return wait({ id, status: 'waiting' as const }, 80);
  },
  sendSpaceAgain: async (id: string) => {
    const s = db.spaces.find((x) => x.id === id);
    if (s?.status !== 'declined') throw new Error('already_sent');
    s.status = 'waiting';
    delete s.no;
    return wait(true, 60);
  },
  updateSpace: async (id: string, input: UpdateSpaceInput) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    if (!(s.canEdit ?? s.mine)) throw new Error('not_yours');
    if (input.about !== undefined && input.about.trim().length < SPACE_ABOUT_MIN) throw new Error('about_short');
    if (input.title !== undefined) {
      const title = input.title.trim();
      if (s.status === 'open' && title !== s.title) s.newTitle = title;
      else {
        s.title = title;
        delete s.newTitle;
      }
    }
    if (input.about !== undefined) s.about = input.about.trim();
    if (input.colour !== undefined) s.colour = input.colour;
    if (input.ours) s.initial = '';
    else if (input.mark !== undefined) s.initial = input.mark;
    if (input.picture === null) s.picture = null;
    if (input.private !== undefined) s.private = input.private;
    if (input.rules !== undefined) s.rules = input.rules;
    if (input.topics !== undefined) s.topics = input.topics;
    if (input.own_topics !== undefined) s.ownTopics = input.own_topics;
    if (input.cover === null) s.cover = null; // offline there is nowhere to fetch an uploaded photo from
    if (input.photos) s.photos = (s.photos ?? []).filter((p) => input.photos!.includes(p.id));
    return wait(true, 60);
  },
  couldKeep: async (id: string, q: string): Promise<Person[]> => {
    const kept = db.spaces.find((s) => s.id === id)?.keepers?.map((k) => k.handle) ?? [];
    const t = q.toLowerCase();
    const all = PEOPLE.filter((p) => p.name.toLowerCase().includes(t) || p.handle.toLowerCase().includes(t));
    return wait(all.filter((p) => !kept.includes(p.handle)).slice(0, 6));
  },
  sawSpaces: async (ids: string[]) => {
    for (const s of db.spaces) if (ids.includes(s.id)) s.fresh = false;
    return wait(true, 20);
  },
  addKeeper: async (spaceId: string, handle: string) => {
    const s = db.spaces.find((x) => x.id === spaceId);
    const h = handle.startsWith('@') ? handle : `@${handle}`;
    if (!s) throw new Error('not_found');
    s.keepers = [...(s.keepers ?? []).filter((k) => k.handle !== h), { name: h.slice(1), handle: h }];
    return wait(true, 40);
  },
  removeKeeper: async (spaceId: string, handle: string) => {
    const s = db.spaces.find((x) => x.id === spaceId);
    const h = handle.startsWith('@') ? handle : `@${handle}`;
    if (s) s.keepers = (s.keepers ?? []).filter((k) => k.handle !== h);
    return wait(true, 40);
  },
  deleteSpace: async (id: string) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    if (!s.mine) throw new Error('not_yours');
    if (s.status === 'open') throw new Error('space_open');
    db.spaces = db.spaces.filter((x) => x.id !== id);
    return wait(true, 60);
  },
  toInvite: async (): Promise<Person[]> => wait(db.friends.map(person)),
  /** Invite people from your circle. */
  inviteToSpace: async (id: string, people: string[]) => {
    const s = db.spaces.find((x) => x.id === id);
    if (s?.status !== 'open') throw new Error('not_found');
    return wait(people.filter((p) => db.friends.includes(p)).length, 60);
  },
};
