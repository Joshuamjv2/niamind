import { SpaceCover } from '@/features/spaces/SpaceCover';
import { SHOW_ME } from '@/features/spaces/ShowMe';
import { KnownHere } from '@/features/spaces/KnownHere';
import { WantsIn } from '@/features/spaces/WantsIn';
import { AskingBack } from '@/features/spaces/AskingBack';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, FEED_PAGE } from '@/data/api';
import { Button, DidNotLoad, Dots, emptyLink, EmptyPage, Lock, QuickMenu, Sheet, useToast, Waiting } from '@/ui';
import { useSpaces } from '@/features/spaces/store';
import { SpaceChips } from '@/features/spaces/SpaceChips';
import { useRooms } from '@/features/rooms/hooks';
import { RoomsBlock } from '@/features/rooms/RoomsBlock';
import { useRoomUi } from '@/features/rooms/roomStore';
import { FirstPost } from './FirstPost';
import { PostCard } from './PostCard';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { SpacePhotos } from '@/features/spaces/SpacePhotos';
import { HouseRules } from '@/features/spaces/HouseRules';

import { useCreate } from '@/features/create/createStore';
import { FoldSection } from '@/ui';
import { sharePage } from '@/features/spaces/sharePage';
import { markFeedSeen } from './feedSeen';
import { OnScreen, useSaw } from './saw';
import { useOverscroll } from './useOverscroll';
import { rememberPostOrder } from './postNav';
import { ToOpen } from '@/features/spaces/ToOpen';
import { SpacesForYou, SUGGEST_UNDER, useSpacesForYou } from '@/features/spaces/SpacesForYou';

/** Out there: everything from your spaces, or one space's page (its rooms, then its posts). */
export function FeedScreen() {
  const { space } = useSearch({ from: '/_app/out-there' });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { muted, openPicker } = useSpaces();
  const { compose, startRoom } = useRoomUi();
  const editSpace = useCreate((s) => s.editSpace);
  const invite = useCreate((s) => s.invite);
  const mine = useQuery({
    queryKey: qk.spaces,
    queryFn: api.spaces,
    // while one is filling up, the number keeps up with who joins
    refetchInterval: (q) => (q.state.data?.some((s) => s.gathering && s.id === space) ? 20_000 : false),
  });
  const { data: spaces = [], isPending: spacesComing } = mine;
  const feed = useInfiniteQuery({
    queryKey: qk.feed(space ?? 'all', muted.join(',')),
    queryFn: ({ pageParam }) => api.feed(space, muted, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length >= FEED_PAGE ? last[last.length - 1]!.id : undefined),
  });
  const posts = feed.data?.pages.flat();
  const failed = (!mine.data && mine.error) || (!posts && feed.error);
  const isPending = feed.isPending;
  const newest = feed.data?.pages[0]?.[0]?.createdAt;
  useEffect(() => {
    if (posts) rememberPostOrder(posts.map((p) => p.id));
  }, [posts]);
  useEffect(() => {
    // only the mixed feed moves the marker: one space's page skips other spaces' posts
    if (!space) markFeedSeen(newest);
  }, [space, newest]);
  const here = spaces.find((s) => s.id === space);
  // its posts are on the screen: its dot goes, here and wherever else they're signed in
  const saw = useSaw();
  const shown = !!posts;
  const isNew = !!here?.fresh;
  useEffect(() => {
    if (space && shown && isNew) saw(space);
  }, [space, shown, isNew, saw]);
  const { data: rooms } = useRooms();
  const noRooms = !!rooms && !rooms.some((r) => r.spaceId === space);
  const joinedOpen = spaces.filter((s) => s.joined && s.status === 'open').length;
  const suggest = !here && !!mine.data && joinedOpen < SUGGEST_UNDER;
  const { coming: suggestionsComing } = useSpacesForYou(suggest);
  const endRef = useRef<HTMLDivElement>(null);
  const edge = useOverscroll(endRef, { endReachable: !feed.hasNextPage });

  const [leaving, setLeaving] = useState(false);
  const [more, setMore] = useState(false);
  const leave = async () => {
    if (!here) return;
    setLeaving(false);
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
              <SpaceCover cover={here.cover} title={here.title} />
            </div>
          ) : null}
          <div className="flex items-center gap-3">
            {here.cover ? null : <SpaceBadge space={here} size={48} />}
            <h1 id="space-title" className="m-0 font-display text-[34px] font-bold leading-none tracking-tight">
              {here.title}
            </h1>
            {here.private ? <Lock size={22} /> : null}
          </div>
          <p className="m-0 mt-2.5 text-base leading-snug text-muted">{here.about}</p>
          <KnownHere space={here} />
          <SpacePhotos photos={here.photos ?? []} title={here.title} className="mt-3" />
          {here.rules?.length ? (
            <FoldSection title={`House rules · ${here.rules.length}`} defaultOpen={false} className="mt-3">
              <HouseRules rules={here.rules} title="House rules" />
            </FoldSection>
          ) : null}
          {here.gathering ? <ToOpen space={here} className="mt-4" /> : null}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {here.gathering ? (
              <Button className="!px-4" onClick={() => invite(here.id)}>
                Invite friends
              </Button>
            ) : (
              <>
                <Button className="!px-4" onClick={() => compose(here.id)}>
                  Post here
                </Button>
                <Button variant="secondary" className="!px-4" onClick={() => startRoom(here.id)}>
                  Open a room
                </Button>
              </>
            )}
            {(here.canEdit ?? here.mine) ? (
              <Button variant="secondary" className="!px-4" onClick={() => editSpace(here)}>
                Edit
              </Button>
            ) : null}
            {/* Share and Leave sit in here, so Leave is never one slip away from Post here */}
            <Button
              variant="secondary"
              className="!px-0 min-w-11"
              aria-label={`More for ${here.title}`}
              aria-haspopup="dialog"
              onClick={() => setMore(true)}
            >
              <span aria-hidden="true" className="text-xl leading-none">
                ⋯
              </span>
            </Button>
            <QuickMenu
              open={more}
              onClose={() => setMore(false)}
              title={here.title}
              actions={[
                {
                  label: SHOW_ME,
                  on: !!here.shown,
                  onSelect: async () => {
                    try {
                      await api.showMeIn(here.id, !here.shown);
                      await qc.invalidateQueries({ queryKey: ['spaces'] });
                      say(here.shown ? 'Your friends can’t see you’re here.' : 'Your friends can see you’re here.');
                    } catch {
                      say('Could not change that. Try again.');
                    }
                  },
                },
                ...(here.gathering ? [] : [{ label: 'Invite friends', onSelect: () => invite(here.id) }]),
                {
                  label: 'Share',
                  onSelect: async () => {
                    try {
                      if ((await sharePage(here)) === 'copied') say('Link to its page copied.');
                    } catch {
                      say('Could not share just now.');
                    }
                  },
                },
                { label: `Leave ${here.title}`, danger: true, onSelect: () => setLeaving(true) },
              ]}
            />
            <Sheet open={leaving} onClose={() => setLeaving(false)} title={`Leave ${here.title}?`}>
              <p className="m-0 text-[15px] text-muted">Your posts here are hidden until you come back.</p>
              <div className="mt-4 flex gap-2.5">
                <Button variant="secondary" className="flex-1" onClick={() => setLeaving(false)}>
                  Stay
                </Button>
                <Button className="flex-1 !bg-rust-deep !text-paper" onClick={() => void leave()}>
                  Leave
                </Button>
              </div>
            </Sheet>
          </div>
          <WantsIn space={here} />
          <AskingBack space={here} />
          {here.gathering ? null : (
            <>
              {/* no rooms: wide screens say so once, in the rooms list on the right */}
              <div className={noRooms ? 'xl:hidden' : undefined}>
                <h2 className="nm-heading mt-7">Rooms</h2>
                <RoomsBlock spaceId={here.id} hasOpen />
              </div>
              <h2 className="nm-heading mt-7">Posts</h2>
            </>
          )}
        </section>
      ) : (
        <div className="mt-3">
          <h1 className="sr-only">Out there</h1>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openPicker}
              className="min-h-10 bg-transparent px-0 text-[14px] font-bold text-link"
            >
              Your spaces ▾
            </button>
          </div>
          {suggest ? <SpacesForYou className="mb-4 mt-1" /> : null}
          <h2 className="sr-only">Posts</h2>
        </div>
      )}

      {failed ? (
        <DidNotLoad error={failed} again={() => Promise.all([mine.data ?? mine.refetch(), posts ?? feed.refetch()])} />
      ) : null}
      {!failed && (isPending || suggestionsComing || (spacesComing && !posts?.length)) ? (
        <Waiting as="posts" n={3} className="mt-4" />
      ) : null}
      {posts?.length === 0 && mine.data && !suggestionsComing && !here?.gathering ? (
        here || joinedOpen ? (
          <FirstPost spaceId={here?.id} />
        ) : (
          <EmptyPage art="post" line="Your spaces’ posts land here">
            <Link to="/spaces" className={emptyLink}>
              Find a space
            </Link>
          </EmptyPage>
        )
      ) : null}
      {(suggestionsComing ? undefined : posts)?.map((p) => (
        <OnScreen
          key={p.id}
          watch={!space && !!spaces.find((s) => s.id === p.spaceId)?.fresh}
          seen={() => saw(p.spaceId)}
        >
          <PostCard post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} />
        </OnScreen>
      ))}
      {posts && posts.length > 0 && !suggestionsComing && feed.hasNextPage ? (
        <div className="mt-6 flex justify-center">
          <Button variant="secondary" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
            {feed.isFetchingNextPage ? <Dots /> : 'Show older posts'}
          </Button>
        </div>
      ) : null}
      {/* "caught up" only when you keep pushing past the newest or the last post: no line in the way otherwise */}
      <div
        role="status"
        aria-live="polite"
        className={[
          'pointer-events-none fixed inset-x-0 z-[var(--z-toast)] flex justify-center transition-opacity duration-300',
          edge ? 'opacity-100' : 'opacity-0',
          edge === 'end'
            ? 'bottom-[calc(64px+env(safe-area-inset-bottom))] md:bottom-8'
            : 'top-[calc(64px+env(safe-area-inset-top))] md:top-6',
        ].join(' ')}
      >
        {edge ? (
          <p className="m-0 rounded-full border-[1.5px] border-ink bg-paper px-4 py-1.5 font-hand text-[22px] leading-tight text-ink shadow-[2px_2px_0_var(--color-shadow)]">
            You’re all caught up
          </p>
        ) : null}
      </div>
      <div ref={endRef} aria-hidden="true" />
    </div>
  );
}
