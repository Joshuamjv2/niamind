import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { albumApi, albumKey } from '@/data/api/album';
import { useAuth } from '@/features/auth/store';
import { AlbumScreen } from '@/features/album/AlbumScreen';
import { PostCard } from '@/features/feed/PostCard';
import { Avatar, Chip } from '@/ui';
import { BackIcon } from '@/app/shell/icons';
import { AboutLine, MyAbout } from './AboutMe';
import { keptRepo } from '@/data/device/db';
import { rememberPostOrder } from '@/features/feed/postNav';

export type ProfileTab = 'posts' | 'album' | 'kept';

/**
 * Someone's profile: their album (friends only) and their posts (only from spaces you're in too).
 * `who = 'me'` is your own profile exactly as a friend sees it.
 */
export function ProfileScreen({ who }: { who: string }) {
  const me = who === 'me';
  const myId = useAuth((s) => s.user?.id);
  const id = me ? myId : who;
  // posts first; your own profile also has the posts you kept (only you see that tab)
  const search = useSearch({ strict: false }) as { tab?: ProfileTab };
  const navigate = useNavigate();
  const tab: ProfileTab = search.tab === 'album' || (search.tab === 'kept' && me) ? search.tab : 'posts';
  const setTab = (t: ProfileTab) => void navigate({ to: '.', search: (s: Record<string, unknown>) => ({ ...s, tab: t === 'posts' ? undefined : t }), replace: true } as never);
  const [editing, setEditing] = useState(false);
  const card = useQuery({ queryKey: ['person', id], queryFn: () => api.personCard(id!), enabled: !me && !!id });
  const mine = useQuery({ queryKey: albumKey('me'), queryFn: () => albumApi.get('me'), enabled: me });
  const person = me ? mine.data?.owner : card.data?.person;

  return (
    <div className="pb-8">
      <header className="flex items-center gap-3 pt-3.5">
        {me ? (
          <Link to="/journal" search={{ tab: 'album' }} aria-label="Back to your album" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
        ) : (
          <Link to="/circle" aria-label="Back to your circle" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
        )}
        {person ? <Avatar a={person.avatar} label={person.name} size={56} /> : null}
        <div className="min-w-0">
          <h1 className="m-0 truncate font-display text-2xl font-bold tracking-tight">{me ? 'Your profile' : (person?.name ?? 'Profile')}</h1>
          {person ? <p className="nm-muted m-0 truncate text-sm">{me ? `${person.name} · ${person.handle}` : person.handle}</p> : null}
        </div>
      </header>
      {me ? <MyAbout editing={editing} onDone={() => setEditing(false)} /> : <AboutLine bio={card.data?.bio} link={card.data?.link} />}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div role="group" aria-label="Profile" className="flex gap-2">
          <Chip pressed={tab === 'posts'} onClick={() => setTab('posts')}>Posts</Chip>
          <Chip pressed={tab === 'album'} onClick={() => setTab('album')}>Album</Chip>
          {me ? <Chip pressed={tab === 'kept'} onClick={() => setTab('kept')}>Kept</Chip> : null}
        </div>
        {me ? (
          <button type="button" onClick={() => setEditing(true)} aria-haspopup="dialog" aria-label="Edit your bio and link" className="inline-flex min-h-10 items-center rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink">
            Edit
          </button>
        ) : null}
      </div>
      {tab === 'album' ? <AlbumScreen who={who} embedded preview={me} /> : tab === 'kept' ? <Kept /> : id ? <Posts id={id} /> : null}
    </div>
  );
}

function Posts({ id }: { id: string }) {
  const { data: posts, isPending, isError } = useQuery({ queryKey: ['person-posts', id], queryFn: () => api.personPosts(id) });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  useEffect(() => {
    if (posts) rememberPostOrder(posts.map((p) => p.id));
  }, [posts]);
  if (isPending) return <p className="nm-muted mt-4">One moment…</p>;
  if (isError) return <p className="mt-4">We could not load these right now.</p>;
  if (!posts.length) return <p className="nm-muted mt-4">No posts here yet.</p>;
  return (
    <ul className="m-0 mt-4 flex list-none flex-col gap-4 p-0">
      {posts.map((p) => (
        <li key={p.id}>
          <PostCard post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} />
        </li>
      ))}
    </ul>
  );
}

/** The posts you kept to come back to, newest kept first. Only you see this. */
function Kept() {
  const { data: posts, isPending, isError } = useQuery({
    queryKey: qk.kept,
    queryFn: async () => {
      // posts kept on this phone before keeping moved to your account: bring them along, once
      const old = await keptRepo.ids();
      if (old.length) {
        await Promise.all(old.map((id) => api.keepPost(id, true).catch(() => undefined)));
        await keptRepo.clear();
      }
      return api.keptPosts();
    },
  });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  useEffect(() => {
    if (posts) rememberPostOrder(posts.map((p) => p.id));
  }, [posts]);
  if (isPending) return <p className="nm-muted mt-4">One moment…</p>;
  if (isError) return <p className="mt-4">We could not load these right now.</p>;
  if (!posts.length) return <p className="nm-muted mt-4">Nothing kept yet.</p>;
  return (
    <ul className="m-0 mt-4 flex list-none flex-col gap-4 p-0">
      {posts.map((p) => (
        <li key={p.id}>
          <PostCard post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} />
        </li>
      ))}
    </ul>
  );
}
