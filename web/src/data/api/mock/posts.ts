/** Posts, comments, hearts, keeping, sharing and safety (block, report), on the pretend server. */
import { FEED_PAGE } from '../feedPage';
import type {
  Comment,
  MyPost,
  NewPostInput,
  Post,
  Thread,
  ReportKind,
  ReportReason,
  Update,
  SendLine,
  Sent,
  SentPost,
} from '../types';
import {
  SAMPLE_START,
  db,
  mockTiming,
  wait,
  person,
  commentsOn,
  withState,
  hiddenPost,
  ownPost,
  REPLIES,
} from './state';
import { toFace } from '@/ui/face';

const sentRow = (s: (typeof db.sent)[number]): Sent => ({
  id: s.id,
  sender: person(s.from),
  ...(s.line ? { line: s.line } : {}),
  at: s.at,
});
/** the post behind it, while it may still be shown */
const sentPost = (s: (typeof db.sent)[number]) =>
  db.posts.find((p) => p.id === s.postId && !p.private && !hiddenPost(p) && !db.blocked.includes(s.from));

export const postsMock = {
  feed: (spaceId: string | undefined, muted: string[], before?: string): Promise<Post[]> => {
    const all = db.posts
      .map((p, i) => ({ ...p, createdAt: p.createdAt ?? new Date(SAMPLE_START - i * 3_600_000).toISOString() }))
      .filter((p) => !p.private && !hiddenPost(p) && (spaceId ? p.spaceId === spaceId : !muted.includes(p.spaceId)));
    const from = before ? all.findIndex((p) => p.id === before) + 1 : 0;
    return wait((before && from === 0 ? [] : all.slice(from, from + FEED_PAGE)).map(withState));
  },

  personPosts: (personId: string, _before?: string, spaceId?: string): Promise<Post[]> =>
    wait(
      db.posts
        .filter((p) => !p.private && !hiddenPost(p) && p.authorId === personId && (!spaceId || p.spaceId === spaceId))
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
        .map(withState),
    ),

  post: (id: string): Promise<Post | null> => {
    const p = db.posts.find((x) => x.id === id && (!x.private || x.mine) && !hiddenPost(x));
    return wait(p ? withState(p) : null, 40);
  },

  keepPost: (id: string, on: boolean) => {
    db.kept = on ? [id, ...db.kept.filter((x) => x !== id)] : db.kept.filter((x) => x !== id);
    return wait(true, 40);
  },
  keptPosts: (): Promise<Post[]> =>
    wait(
      db.kept
        .map((id) => db.posts.find((p) => p.id === id))
        .filter((p): p is (typeof db.posts)[number] => !!p)
        .map(withState),
    ),

  /** A heart is private: the person who posted sees who, nobody sees a total. */
  likePost: (id: string, on: boolean) => {
    if (on) db.liked.add(id);
    else db.liked.delete(id);
    return wait(true, 40);
  },
  // the mock keeps the sound in memory (the real API uploads it)
  uploadVoice: async (blob: Blob, secs: number) => {
    const { journalTransport } = await import('@/features/voice/transport');
    return journalTransport.send(blob, secs);
  },
  likeComment: (id: string, on: boolean) => {
    if (on) db.likedComments.add(id);
    else db.likedComments.delete(id);
    return wait(true, 40);
  },
  comments: (postId: string): Promise<Thread> =>
    wait({
      comments: commentsOn(postId)
        .filter((c) => c.authorId === 'me' || (!db.blocked.includes(c.authorId) && !db.reported.has(`comment:${c.id}`)))
        .map((c): Comment => ({
          ...c,
          author: person(c.authorId),
          liked: db.likedComments.has(c.id),
          ...(c.authorId === 'me' ? { likeCount: db.likedComments.has(c.id) ? 1 : 0 } : {}),
        })),
    }),
  addComment: (postId: string, text: string, parent?: string) => {
    const t = text.trim();
    if (!t) return Promise.reject(new Error('empty'));
    const post = db.posts.find((p) => p.id === postId);
    if (!post) return Promise.reject(new Error('not_found'));
    if (post.commentsOff) return Promise.reject(new Error('comments_off'));
    db.nextId += 1;
    const id = 'c' + db.nextId;
    db.comments.push({ id, postId, authorId: 'me', text: t, ago: 'now', ...(parent ? { parent } : {}) });
    // Someone answers a little later, so the conversation can be tried end to end.
    const root = parent ? db.comments.find((c) => c.id === parent) : undefined;
    const who = root && root.authorId !== 'me' ? root.authorId : post.mine ? 'amina' : post.authorId;
    setTimeout(() => {
      db.nextId += 1;
      db.comments.push({
        id: 'c' + db.nextId,
        postId,
        authorId: who,
        text: REPLIES[db.nextId % REPLIES.length]!,
        ago: 'now',
        parent: parent ?? id,
      });
    }, mockTiming.replyMs);
    return wait(id, 60);
  },

  createPost: async (input: NewPostInput) => {
    db.nextId += 1;
    const id = 'p' + db.nextId;
    const { photos: _ids, ...rest } = input; // offline there is nowhere to fetch uploaded photos from
    db.posts.unshift({ id, authorId: 'me', mine: true, ago: 'just now', createdAt: new Date().toISOString(), ...rest });
    return wait(id, 80);
  },

  // ---------- rooms ----------
  /** Your posts with what happened on them. Only you get this. */
  myPosts: (): Promise<MyPost[]> =>
    wait(
      db.posts
        .filter((p) => p.mine)
        .map((p): MyPost => {
          const likers = (db.likesOn[p.id] ?? []).map(person);
          const seen = db.seen[p.id] ?? { likes: 0, comments: 0 };
          const n = commentsOn(p.id).filter((c) => c.authorId !== 'me').length;
          return {
            ...withState(p),
            likers,
            newLikes: Math.max(0, likers.length - seen.likes),
            newComments: Math.max(0, n - seen.comments),
          };
        }),
    ),
  markActivitySeen: async (id: string) => {
    const p = ownPost(id);
    db.seen[p.id] = {
      likes: (db.likesOn[p.id] ?? []).length,
      comments: commentsOn(p.id).filter((c) => c.authorId !== 'me').length,
    };
    return wait(true, 40);
  },
  setPostPrivate: async (id: string, isPrivate: boolean) => {
    ownPost(id).private = isPrivate;
    return wait(true, 60);
  },
  updatePost: async (id: string, c: { commentsOff?: boolean; shareOpen?: boolean; pinned?: boolean }) => {
    const p = ownPost(id);
    if (c.pinned && !p.pinned && db.posts.filter((x) => x.mine && x.pinned).length >= 2)
      throw new Error('too_many_pins');
    if (c.pinned !== undefined) p.pinned = c.pinned;
    if (c.commentsOff !== undefined) p.commentsOff = c.commentsOff;
    if (c.shareOpen !== undefined) p.shareOpen = c.shareOpen;
    return wait(true, 60);
  },
  sharePost: async (id: string, named?: boolean) => {
    const p = db.posts.find((x) => x.id === id);
    if (!p || p.private || (!p.mine && p.shareOpen === false)) throw new Error('not_shareable');
    if (p.mine) {
      p.shared = true;
      if (named !== undefined) p.shareNamed = named;
    }
    return wait(
      { url: `https://niamind.com/posts/${id}`, image: `https://api.niamind.com/p/posts/${id}/image.png` },
      60,
    );
  },
  sendPost: async (id: string, to: string[], _line?: SendLine) => {
    const p = db.posts.find((x) => x.id === id);
    if (!p || !withState(p).canShare) throw new Error('forbidden');
    if (to.some((t) => !db.friends.includes(t))) throw new Error('forbidden');
    db.sentOut[id] = [...new Set([...(db.sentOut[id] ?? []), ...to])];
    return wait(true, 60);
  },
  sentTo: async (id: string) => wait(db.sentOut[id] ?? []),
  sentToMe: async (): Promise<Sent[]> => wait(db.sent.filter((s) => !s.opened && sentPost(s)).map(sentRow)),
  sentPost: async (sendId: string): Promise<SentPost | null> => {
    const s = db.sent.find((x) => x.id === sendId);
    const p = s && sentPost(s);
    if (!s || !p) return wait(null);
    const spaceTitle = db.spaces.find((x) => x.id === p.spaceId)?.title ?? '';
    const post = withState(p);
    return wait({
      ...sentRow(s),
      spaceTitle,
      inside: s.inside,
      post: s.inside
        ? post
        : {
            ...post,
            authorId: 'someone',
            author: { id: 'someone', name: `Someone in ${spaceTitle}`, handle: '', avatar: toFace({}) },
            canShare: false,
            commentCount: 0,
          },
    });
  },
  markSentOpened: async (sendId: string) => {
    const s = db.sent.find((x) => x.id === sendId);
    if (s) s.opened = true;
    return wait(true, 30);
  },
  stopSharing: async (id: string) => {
    const p = ownPost(id);
    p.shared = false;
    p.shareOpen = false;
    return wait(true, 60);
  },
  removeFromSpace: async (spaceId: string, personId: string) => {
    db.posts = db.posts.filter((p) => !(p.spaceId === spaceId && p.authorId === personId));
    return wait(true, 60);
  },
  appealRemoval: async (spaceId: string) => {
    const s = db.spaces.find((x) => x.id === spaceId);
    if (!s || s.removed !== 'removed') throw new Error('not_found');
    s.removed = 'asked';
    return wait(true, 60);
  },
  answerAsking: async (spaceId: string, personId: string) => {
    const s = db.spaces.find((x) => x.id === spaceId);
    if (s) s.asking = (s.asking ?? []).filter((a) => a.person.id !== personId);
    return wait(true, 60);
  },
  updates: async (): Promise<Update[]> =>
    wait(
      [...db.updates]
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((u) => ({ ...u, new: db.updatesSeen === null || u.at > db.updatesSeen })),
    ),
  updatesNew: async () => wait(db.updates.some((u) => db.updatesSeen === null || u.at > db.updatesSeen)),
  seenUpdates: async () => {
    db.updatesSeen = new Date().toISOString();
    return wait(true, 30);
  },
  blockPerson: async (id: string) => {
    if (!db.blocked.includes(id)) db.blocked.unshift(id);
    db.friends = db.friends.filter((f) => f !== id);
    db.requests = db.requests.filter((r) => r.personId !== id);
    db.asked = db.asked.filter((a) => a !== id);
    return wait(true, 60);
  },
  unblockPerson: async (id: string) => {
    db.blocked = db.blocked.filter((b) => b !== id);
    return wait(true, 60);
  },
  blocked: async () => wait(db.blocked.map(person)),
  report: async (kind: ReportKind, id: string, _reason: ReportReason, _note?: string) => {
    db.reported.add(`${kind}:${id}`);
    return wait(true, 60);
  },
  removeComment: async (id: string) => {
    const c = db.comments.find((x) => x.id === id);
    const p = c && db.posts.find((x) => x.id === c.postId);
    if (!c || (c.authorId !== 'me' && !p?.mine)) throw new Error('not_yours');
    db.comments = db.comments.filter((x) => x.id !== id && x.parent !== id);
    return wait(true, 60);
  },
  removePost: async (id: string) => {
    ownPost(id);
    db.posts = db.posts.filter((p) => p.id !== id);
    db.comments = db.comments.filter((c) => c.postId !== id);
    return wait(true, 60);
  },
};
