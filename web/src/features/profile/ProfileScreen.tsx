import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { albumApi, albumKey } from '@/data/api/album';
import { useAuth } from '@/features/auth/store';
import { MyFaceButton } from '@/features/face/FaceEditor';
import { myFace } from '@/features/face/myFace';
import { AlbumScreen } from '@/features/album/AlbumScreen';
import { PostCard } from '@/features/feed/PostCard';
import { Button, DidNotLoad, emptyLinkQuiet, EmptyPage, FaceButton, PersonName, Tabs, Waiting } from '@/ui';
import { useRoomUi } from '@/features/rooms/roomStore';
import { BackIcon } from '@/app/shell/icons';
import { AboutLine, MyAbout } from './AboutMe';
import { rememberPostOrder } from '@/features/feed/postNav';
import { KeptPosts } from '@/features/feed/KeptPosts';

export type ProfileTab = 'posts' | 'album' | 'kept';

/**
 * Someone's profile: their album (friends only) and their posts (only from spaces you're in too).
 * `who = 'me'` is your own profile exactly as a friend sees it, plus Kept: the posts you saved, which only you see
 * (like saved posts elsewhere).
 */
export function ProfileScreen({ who }: { who: string }) {
  const me = who === 'me';
  const myId = useAuth((s) => s.user?.id);
  const id = me ? myId : who;
  // posts first
  const search = useSearch({ strict: false }) as { tab?: ProfileTab };
  const navigate = useNavigate();
  const tab: ProfileTab = search.tab === 'album' ? 'album' : search.tab === 'kept' && me ? 'kept' : 'posts';
  const setTab = (t: ProfileTab) =>
    void navigate({
      to: '.',
      search: (s: Record<string, unknown>) => ({ ...s, tab: t === 'posts' ? undefined : t }),
      replace: true,
    } as never);
  const [editing, setEditing] = useState(false);
  const card = useQuery({ queryKey: ['person', id], queryFn: () => api.personCard(id!), enabled: !me && !!id });
  const mine = useQuery({ queryKey: albumKey('me'), queryFn: () => albumApi.get('me'), enabled: me });
  const user = useAuth((s) => s.user);
  // your own face and name come from your account, so they show even before the album loads
  const person = me
    ? user
      ? { name: user.display_name, handle: `@${user.handle}`, avatar: myFace(user) }
      : mine.data?.owner
    : card.data?.person;

  return (
    <div className="pb-8">
      <header className="flex items-center gap-3 pt-3.5">
        {me ? (
          <Link
            to="/journal"
            search={{ tab: 'album' }}
            aria-label="Back to your album"
            className="-ml-2 grid size-11 flex-none place-items-center text-ink"
          >
            <BackIcon />
          </Link>
        ) : (
          <Link
            to="/circle"
            aria-label="Back to your circle"
            className="-ml-2 grid size-11 flex-none place-items-center text-ink"
          >
            <BackIcon />
          </Link>
        )}
        {person && !me ? <FaceButton a={person.avatar} label={person.name} size={56} /> : null}
        <div className="min-w-0">
          <h1 className="m-0 truncate font-display text-2xl font-bold tracking-tight">
            {me ? 'Your profile' : person ? <PersonName p={person} /> : 'Profile'}
          </h1>
          {person && !me ? <p className="nm-muted m-0 truncate text-sm">{person.handle}</p> : null}
          {card.data?.email ? <p className="nm-muted m-0 text-sm">{card.data.email}</p> : null}
        </div>
      </header>
      {me && person ? (
        <div className="mt-2 flex items-center gap-3.5">
          <MyFaceButton size={64} />
          <div className="min-w-0">
            <p className="m-0 truncate font-display text-[22px] font-extrabold leading-tight">
              <PersonName p={person} />
            </p>
            <p className="nm-muted m-0 truncate text-[15px]">{person.handle}</p>
          </div>
        </div>
      ) : null}
      {me ? (
        <MyAbout editing={editing} onDone={() => setEditing(false)} />
      ) : (
        <AboutLine bio={card.data?.bio} link={card.data?.link} />
      )}
      <Tabs
        label="Profile"
        className="mt-3"
        items={[
          { k: 'posts' as const, label: 'Posts' },
          { k: 'album' as const, label: 'Album' },
          ...(me
            ? [
                {
                  k: 'kept' as const,
                  name: 'Kept, only you see these',
                  label: (
                    <span className="inline-flex items-center gap-1" title="Only you see these">
                      Kept
                      <svg
                        aria-hidden="true"
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="5" y="11" width="14" height="10" rx="2" />
                        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                      </svg>
                    </span>
                  ),
                },
              ]
            : []),
        ]}
        value={tab}
        onChange={setTab}
        end={
          me ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-haspopup="dialog"
              aria-label="Edit your bio and link"
              className="min-h-11 bg-transparent px-1 text-[15px] font-bold text-link"
            >
              Edit
            </button>
          ) : undefined
        }
      />
      {tab === 'album' ? (
        <AlbumScreen who={who} embedded preview={me} />
      ) : tab === 'kept' ? (
        <KeptPosts />
      ) : id ? (
        <Posts id={id} me={me} name={person?.name} friend={card.data?.relation === 'friends'} />
      ) : null}
    </div>
  );
}

function Posts({ id, me, name, friend }: { id: string; me: boolean; name?: string | undefined; friend: boolean }) {
  const compose = useRoomUi((s) => s.compose);
  const {
    data: posts,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({ queryKey: ['person-posts', id], queryFn: () => api.personPosts(id) });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  useEffect(() => {
    if (posts) rememberPostOrder(posts.map((p) => p.id));
  }, [posts]);
  if (isPending) return <Waiting as="posts" className="mt-4" />;
  if (isError) return <DidNotLoad error={error} again={refetch} />;
  if (!posts.length)
    return me ? (
      <EmptyPage art="post" line="Your posts will live here">
        <Button onClick={() => compose()}>Write a post</Button>
      </EmptyPage>
    ) : (
      <EmptyPage art="post" line={`${name ?? 'They'} ${name ? 'hasn’t' : 'haven’t'} posted here yet`}>
        {friend ? (
          <Link to="/letters/new" search={{ to: id }} className={emptyLinkQuiet}>
            Write to {name}
          </Link>
        ) : null}
      </EmptyPage>
    );
  return (
    <ul className="m-0 mt-4 flex list-none flex-col gap-4 p-0">
      {posts.map((p) => (
        <li key={p.id}>
          <PostCard post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} onProfile />
        </li>
      ))}
    </ul>
  );
}
