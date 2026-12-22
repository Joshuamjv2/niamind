import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { EmptyPage, emptyLink } from '@/ui';
import { api, qk } from '@/data/api';
import { takeKept } from '@/data/journal/moving';
import { useAuth } from '@/features/auth/store';
import { PostCard } from './PostCard';
import { rememberPostOrder } from './postNav';

/** The posts you kept to come back to, newest kept first. Only you see this. */
export function KeptPosts() {
  const {
    data: posts,
    isPending,
    isError,
  } = useQuery({
    queryKey: qk.kept,
    queryFn: async () => {
      // posts kept on this phone before keeping moved to your account: bring them along, once
      const me = useAuth.getState().user?.id;
      if (me)
        await takeKept(me, async (ids) => {
          await Promise.all(ids.map((id) => api.keepPost(id, true).catch(() => undefined)));
        }).catch(() => undefined);
      return api.keptPosts();
    },
  });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  useEffect(() => {
    if (posts) rememberPostOrder(posts.map((p) => p.id));
  }, [posts]);
  if (isPending) return <p className="nm-muted mt-4">One moment…</p>;
  if (isError) return <p className="mt-4">We could not load these right now.</p>;
  if (!posts.length)
    return (
      <EmptyPage art="kept" line="Posts you love go here">
        <Link to="/out-there" search={{}} className={emptyLink}>
          See what’s out there
        </Link>
      </EmptyPage>
    );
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
