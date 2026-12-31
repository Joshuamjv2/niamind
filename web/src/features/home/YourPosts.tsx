import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type MyPost, type Space } from '@/data/api';
import { Button, EmptyPage, useToast } from '@/ui';
import { CommentIcon, HeartIcon } from '@/app/shell/icons';
import { PostBody } from '@/features/feed/PostBody';
import { usePostSheets } from '@/features/feed/postSheets';
import { useRoomUi } from '@/features/rooms/roomStore';
import { useNavigate } from '@tanstack/react-router';
import { useState, type MouseEvent } from 'react';
import { PhotoViewer, viewerSource } from '@/ui/PhotoViewer';
import { rememberPostOrder } from '@/features/feed/postNav';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** What is happening on what you posted. Likes are only ever shown to you. */
export function activityText(p: MyPost): string {
  const fresh = [
    p.newLikes && plural(p.newLikes, 'new like'),
    p.newComments && plural(p.newComments, 'new comment'),
  ].filter(Boolean);
  if (fresh.length) return `${fresh.join(' · ')}. Tap when you’ve seen it.`;
  const total = [
    p.likers.length && plural(p.likers.length, 'like'),
    p.commentCount && plural(p.commentCount, 'comment'),
  ].filter(Boolean);
  return total.length ? `${total.join(' · ')}. Only you see likes.` : 'Posted. No activity yet.';
}

const btn = 'flex min-h-11 items-center gap-1.5 bg-transparent p-0 text-[15px] font-bold';
// tapping the post opens it, like in the feed; its own buttons and players still do their own thing
const opensPost = (e: MouseEvent) => !(e.target as HTMLElement).closest('button, a, input, audio, [role="button"]');

/** `order`: the list it sits in, so the post page's arrows step through your posts. */
function Row({ p, space, order }: { p: MyPost; space?: Space; order?: string[] }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { openLikers } = usePostSheets();
  const navigate = useNavigate();
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: qk.myPosts }), qc.invalidateQueries({ queryKey: ['feed'] })]);
  const hasNew = p.newLikes + p.newComments > 0;
  const short = space?.title.split(',')[0] ?? 'the space';
  const [photo, setPhoto] = useState<number | null>(null);
  const inOrder = () => rememberPostOrder(order ?? [p.id]);
  const open = (hash?: string) => {
    inOrder();
    void navigate({ to: '/posts/$id', params: { id: p.id }, ...(hash ? { hash } : {}) });
  };
  return (
    <article
      className="cursor-pointer rounded-3xl border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]"
      onClick={(e) => opensPost(e) && open()}
    >
      <div className="flex items-center gap-2.5">
        <span className="min-w-0 flex-1">
          <span className="block font-bold">You</span>
          <span className="nm-muted block text-[13px]">
            {space?.title} · {p.ago}
          </span>
        </span>
        <span
          className="flex-none rounded-full border-[1.5px] border-ink px-2.5 py-0.5 text-xs font-bold"
          style={{ background: p.private ? 'var(--color-lavender)' : 'var(--color-mint)' }}
        >
          {p.private ? 'Only me' : `Public in ${short}`}
        </span>
      </div>
      <PostBody post={p} onPhoto={setPhoto} onOpen={inOrder} />
      {p.photos?.length ? (
        // the viewer sits inside the card: tapping in it must not open the post
        <span className="contents" onClick={(e) => e.stopPropagation()}>
          <PhotoViewer
            photos={p.photos.map((m, i) => ({
              key: m.id,
              ...viewerSource(m.variants),
              alt: m.alt_text || `Photo ${i + 1} of ${p.photos!.length}, from your post`,
            }))}
            index={photo}
            onIndex={setPhoto}
          />
        </span>
      ) : null}
      {p.private ? (
        <p className="nm-muted m-0 mt-2 text-sm font-semibold">Only you can see this now. It’s out of the space.</p>
      ) : null}
      <button
        type="button"
        aria-label={hasNew ? `New activity: ${activityText(p)}` : 'Activity on this post'}
        onClick={async () => {
          if (!hasNew) return;
          await api.markActivitySeen(p.id);
          await refresh();
        }}
        className="mt-2 flex min-h-10 w-full items-center gap-2 bg-transparent p-0 text-left text-sm font-bold"
      >
        {hasNew ? <span aria-hidden="true" className="size-[9px] flex-none rounded-full bg-rust" /> : null}
        <span>{activityText(p)}</span>
      </button>
      <div className="flex flex-wrap items-center gap-x-[18px]">
        <button type="button" aria-label="Comments" onClick={() => open('comments')} className={btn}>
          <CommentIcon />
          {p.commentCount || null}
        </button>
        {p.likers.length ? (
          <button type="button" aria-label="Who liked this post" onClick={() => openLikers(p.id)} className={btn}>
            <HeartIcon filled />
            Liked by
          </button>
        ) : null}
        <button
          type="button"
          className={btn + ' text-link'}
          onClick={async () => {
            await api.setPostPrivate(p.id, !p.private);
            await refresh();
            say(p.private ? `Back in ${short}.` : 'Only you can see it now.');
          }}
        >
          {p.private ? 'Make public' : 'Make private'}
        </button>
        <button
          type="button"
          className={btn + ' text-rust-deep'}
          onClick={async () => {
            await api.removePost(p.id);
            await refresh();
            say('Removed. It’s gone from the space.');
          }}
        >
          Remove
        </button>
      </div>
    </article>
  );
}

export function YourPosts({ posts, spaces }: { posts: MyPost[]; spaces: Space[] }) {
  const compose = useRoomUi((s) => s.compose);
  if (posts.length === 0)
    return (
      <EmptyPage art="post" line="Your posts will live here">
        <Button onClick={() => compose()}>Write a post</Button>
      </EmptyPage>
    );
  return (
    <div className="mt-1.5 flex flex-col gap-5">
      <button
        type="button"
        onClick={() => compose()}
        className="inline-flex min-h-11 items-center self-start rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]"
      >
        + New post
      </button>
      {posts.map((p) => (
        <Row key={p.id} p={p} space={spaces.find((s) => s.id === p.spaceId)} order={posts.map((x) => x.id)} />
      ))}
    </div>
  );
}

export function useMyPosts() {
  return useQuery({ queryKey: qk.myPosts, queryFn: api.myPosts });
}
