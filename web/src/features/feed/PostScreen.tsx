import { useEffect } from 'react';
import { useLocation, useNavigate, useParams, useRouter } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { BackIcon } from '@/app/shell/icons';
import { PostCard } from './PostCard';
import { CommentThread } from './CommentThread';
import { usePostNav } from './postNav';
import { DidNotLoad, Waiting } from '@/ui';

const arrow =
  'grid size-11 place-items-center rounded-full border-[1.5px] border-ink bg-paper text-ink disabled:border-line disabled:text-line';

/** One post, the whole screen: every photo, all of its words in the way they were written, then its comments. */
export function PostScreen() {
  const { id } = useParams({ from: '/_app/posts/$id' });
  const router = useRouter();
  const { data: post, isPending, error, refetch } = useQuery({ queryKey: qk.post(id), queryFn: () => api.post(id) });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const here = post ? spaces.find((s) => s.id === post.spaceId) : undefined;
  const navigate = useNavigate();
  const back = () => (window.history.length > 1 ? router.history.back() : void router.navigate({ to: '/out-there' }));
  // step through the list you came from; replace, so Back still returns to that list
  const ids = usePostNav((s) => s.ids);
  const at = ids.indexOf(id);
  const prev = at > 0 ? ids[at - 1] : undefined;
  const next = at >= 0 && at < ids.length - 1 ? ids[at + 1] : undefined;
  const go = (to: string | undefined) => to && void navigate({ to: '/posts/$id', params: { id: to }, replace: true });
  useEffect(() => {
    document.querySelector('main')?.scrollTo?.({ top: 0 });
  }, [id]);
  // from a post's comment button: straight to its comments, past however long the post is
  const hash = useLocation({ select: (l) => l.hash });
  const ready = !!post;
  useEffect(() => {
    if (ready && hash === 'comments') document.getElementById('comments')?.scrollIntoView?.();
  }, [id, hash, ready]);

  return (
    <div className="pb-8">
      {/* stays in view, so the next post is never a scroll away */}
      <div className="sticky -top-2 z-10 -mx-4 -mt-2 flex items-center gap-2 bg-cream px-4 pb-1 pt-2 md:-top-3 md:shadow-[0_-12px_0_var(--color-cream)]">
        <button
          type="button"
          onClick={back}
          aria-label="Back"
          className="-ml-2 grid size-11 place-items-center rounded-full bg-transparent"
        >
          <BackIcon />
        </button>
        {at >= 0 ? (
          <nav aria-label="Other posts" className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              className={arrow}
              aria-label="Previous post"
              title="Previous post"
              disabled={!prev}
              onClick={() => go(prev)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
            <button
              type="button"
              className={arrow}
              aria-label="Next post"
              title="Next post"
              disabled={!next}
              onClick={() => go(next)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          </nav>
        ) : null}
      </div>
      {isPending ? <Waiting as="posts" n={1} className="mt-3" /> : null}
      {error && !post ? <DidNotLoad error={error} again={refetch} className="mt-2" /> : null}
      {post === null ? <p className="mt-2 font-bold">This post isn’t here any more.</p> : null}
      {post ? (
        <>
          <h1 className="sr-only">{post.mine ? 'Your post' : `A post by ${post.author.name}`}</h1>
          <PostCard key={post.id} post={post} author={post.author} space={here} full />
          <CommentThread
            key={`c-${post.id}`}
            postId={post.id}
            postAuthorId={post.authorId}
            commentsOff={!!post.commentsOff}
            keptSpace={here?.canEdit ? { id: here.id, title: here.title } : null}
          />
        </>
      ) : null}
    </div>
  );
}
