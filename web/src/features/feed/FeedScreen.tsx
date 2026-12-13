import { useEffect } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Button, useToast, Hint } from '@/ui';
import { useSpaces } from '@/features/spaces/store';
import { SpaceChips } from '@/features/spaces/SpaceChips';
import { RoomsBlock } from '@/features/rooms/RoomsBlock';
import { useRoomUi } from '@/features/rooms/roomStore';
import { PostCard } from './PostCard';

/** Out there: everything from your spaces, or one space's page (its rooms, then its posts). */
export function FeedScreen() {
  const { space } = useSearch({ from: '/_app/out-there' });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { muted, markSeen } = useSpaces();
  const { compose, startRoom } = useRoomUi();
  useEffect(() => {
    if (space) markSeen(space);
  }, [space, markSeen]);
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const { data: posts, isPending } = useQuery({ queryKey: qk.feed(space ?? 'all', muted.join(',')), queryFn: () => api.feed(space, muted) });
  const here = spaces.find((s) => s.id === space);

  const leave = async () => {
    if (!here) return;
    try {
      await api.leaveSpace(here.id);
      await qc.invalidateQueries({ queryKey: ['spaces'] });
      say(`You left ${here.title}. You can find it again any time.`);
      void navigate({ to: '/out-there', search: {} });
    } catch {
      say('Could not leave right now. Try again.');
    }
  };

  return (
    <div>
      <SpaceChips selected={space} />

      {here ? (
        <section aria-labelledby="space-title" className="nm-pop mt-4">
          <h1 id="space-title" className="m-0 font-display text-[34px] font-bold leading-none tracking-tight">{here.title}</h1>
          <p className="m-0 mt-2.5 text-base leading-snug text-muted">{here.about}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <Button onClick={() => compose(here.id)}>Post here</Button>
            <Button variant="secondary" onClick={() => startRoom(here.id)}>Open a room</Button>
            <button type="button" onClick={() => void leave()} className="min-h-11 bg-transparent px-1.5 text-sm font-semibold text-muted underline">Leave</button>
          </div>
          <h2 className="m-0 mt-7 text-[13px] font-extrabold uppercase tracking-wider text-muted">Rooms</h2>
          <RoomsBlock spaceId={here.id} />
          <h2 className="m-0 mt-7 text-[13px] font-extrabold uppercase tracking-wider text-muted">Posts</h2>
        </section>
      ) : (
        <div className="mt-3">
          <Hint id="out-there" className="mt-0.5 text-[15px] leading-snug text-muted">New from people in your spaces. Pick a space above to go to one.</Hint>
        </div>
      )}

      {isPending ? <p className="mt-6 text-muted">Gathering posts…</p> : null}
      {posts?.length === 0 ? <p className="mt-6 text-muted">Nothing here yet. That is allowed.</p> : null}
      {posts?.map((p) => <PostCard key={p.id} post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} />)}
      {posts && posts.length > 0 ? <p className="mb-0 mt-8 text-center font-hand text-2xl text-muted">That is everything for now.</p> : null}
    </div>
  );
}
