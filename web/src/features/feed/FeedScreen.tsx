import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, FEED_PAGE } from '@/data/api';
import { Button, useToast, Hint } from '@/ui';
import { useSpaces } from '@/features/spaces/store';
import { SpaceChips } from '@/features/spaces/SpaceChips';
import { RoomsBlock } from '@/features/rooms/RoomsBlock';
import { useRoomUi } from '@/features/rooms/roomStore';
import { PostCard } from './PostCard';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { SpacePhotos } from '@/features/spaces/SpacePhotos';
import { HouseRules } from '@/features/spaces/HouseRules';
import { Photo } from '@/features/media/Photo';
import { useCreate } from '@/features/create/createStore';
import { FoldSection } from '@/ui';
import { sharePage } from '@/features/spaces/sharePage';
import { feedSeenAt, markFeedSeen, newCount } from './feedSeen';

/** Out there: everything from your spaces, or one space's page (its rooms, then its posts). */
export function FeedScreen() {
  const { space } = useSearch({ from: '/_app/out-there' });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { muted, markSeen } = useSpaces();
  const { compose, startRoom } = useRoomUi();
  const editSpace = useCreate((s) => s.editSpace);
  useEffect(() => {
    if (space) markSeen(space);
  }, [space, markSeen]);
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const feed = useInfiniteQuery({
    queryKey: qk.feed(space ?? 'all', muted.join(',')),
    queryFn: ({ pageParam }) => api.feed(space, muted, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length >= FEED_PAGE ? last[last.length - 1]!.id : undefined),
  });
  const posts = feed.data?.pages.flat();
  const isPending = feed.isPending;
  // where you got up to last time; kept fixed while you are here so the line doesn't jump
  const [since] = useState(feedSeenAt);
  const fresh = posts ? newCount(posts, since) : 0;
  const newest = feed.data?.pages[0]?.[0]?.createdAt;
  useEffect(() => {
    // only the mixed feed moves the marker: one space's page skips other spaces' posts
    if (!space) markFeedSeen(newest);
  }, [space, newest]);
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
          {here.cover ? (
            <div className="mb-4 overflow-hidden rounded-[20px] border-[1.5px] border-ink">
              <Photo media={here.cover} ratio="16 / 7" frameless rounded="rounded-none" sizes="(min-width: 640px) 640px, 100vw" eager />
            </div>
          ) : null}
          <div className="flex items-center gap-3">
            {here.cover ? null : <SpaceBadge space={here} size={48} />}
            <h1 id="space-title" className="m-0 font-display text-[34px] font-bold leading-none tracking-tight">{here.title}</h1>
          </div>
          <p className="m-0 mt-2.5 text-base leading-snug text-muted">{here.about}</p>
          <SpacePhotos photos={here.photos ?? []} title={here.title} className="mt-3" />
          {here.keepers?.length ? <p className="m-0 mt-2 text-[14px] text-muted">Looked after by {here.keepers.map((k) => k.name).join(', ')}.</p> : null}
          {here.rules?.length ? (
            <FoldSection title={`House rules · ${here.rules.length}`} defaultOpen={false} className="mt-3">
              <HouseRules rules={here.rules} title="House rules" />
            </FoldSection>
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <Button onClick={() => compose(here.id)}>Post here</Button>
            <Button variant="secondary" onClick={() => startRoom(here.id)}>Open a room</Button>
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  if ((await sharePage(here)) === 'copied') say('Link to its page copied.');
                } catch {
                  say('Could not share just now.');
                }
              }}
            >
              Share
            </Button>
            {(here.canEdit ?? here.mine) ? <Button variant="secondary" onClick={() => editSpace(here)}>Edit</Button> : null}
            <button type="button" onClick={() => void leave()} className="min-h-11 bg-transparent px-1.5 text-sm font-semibold text-muted underline">Leave</button>
          </div>
          <h2 className="m-0 mt-7 text-[13px] font-extrabold uppercase tracking-wider text-muted">Rooms</h2>
          <RoomsBlock spaceId={here.id} />
          <h2 className="m-0 mt-7 text-[13px] font-extrabold uppercase tracking-wider text-muted">Posts</h2>
        </section>
      ) : (
        <div className="mt-3">
          <h1 className="sr-only">Out there</h1>
          <h2 className="sr-only">Posts</h2>
          <Hint id="out-there" className="mt-0.5 text-[15px] leading-snug text-muted">New from people in your spaces. Pick a space above to go to one.</Hint>
        </div>
      )}

      {isPending ? <p className="mt-6 text-muted">Gathering posts…</p> : null}
      {posts?.length === 0 ? <p className="mt-6 text-muted">Nothing here yet. That is allowed.</p> : null}
      {posts?.map((p, i) => (
        <Fragment key={p.id}>
          {since && i === fresh ? <CaughtUp nothingNew={fresh === 0} /> : null}
          <PostCard post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} />
        </Fragment>
      ))}
      {posts && posts.length > 0 ? (
        feed.hasNextPage ? (
          <div className="mt-6 flex justify-center">
            <Button variant="secondary" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
              {feed.isFetchingNextPage ? 'Loading…' : 'Show older posts'}
            </Button>
          </div>
        ) : (
          <div className="mt-8 text-center">
            <p className="m-0 font-hand text-[26px] leading-tight text-ink">That’s everything.</p>
            <p className="m-0 mt-1 text-[15px] text-muted">Go live a little. We’ll be here.</p>
          </div>
        )
      ) : null}
    </div>
  );
}

/** The line where new posts end. Everything under it you have seen before. */
function CaughtUp({ nothingNew }: { nothingNew: boolean }) {
  return (
    <div role="separator" aria-label="You're all caught up" className="my-6 flex items-center gap-3">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      <div className="text-center">
        <p className="m-0 font-hand text-[26px] leading-tight text-ink">You’re all caught up</p>
        <p className="m-0 mt-0.5 text-[14px] text-muted">{nothingNew ? 'Nothing new since you last looked. Older posts are below.' : 'That’s everything new. Older posts are below.'}</p>
      </div>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  );
}
