import { useParams, useRouter } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { BackIcon } from '@/app/shell/icons';
import { PostCard } from './PostCard';
import { CommentThread } from './CommentThread';

/** One post, the whole screen: every photo, all of its words in the way they were written, then its comments. */
export function PostScreen() {
  const { id } = useParams({ from: '/_app/posts/$id' });
  const router = useRouter();
  const { data: post, isPending } = useQuery({ queryKey: qk.post(id), queryFn: () => api.post(id) });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const back = () => (window.history.length > 1 ? router.history.back() : void router.navigate({ to: '/out-there' }));

  return (
    <div className="pb-8">
      <button type="button" onClick={back} aria-label="Back" className="-ml-2 grid size-11 place-items-center rounded-full bg-transparent">
        <BackIcon />
      </button>
      {isPending ? <p className="nm-muted mt-2" role="status">Opening the post…</p> : null}
      {!isPending && !post ? <p className="mt-2 font-bold">This post isn’t here any more.</p> : null}
      {post ? (
        <>
          <h1 className="sr-only">{post.mine ? 'Your post' : `A post by ${post.author.name}`}</h1>
          <PostCard post={post} author={post.author} space={spaces.find((s) => s.id === post.spaceId)} full />
          <CommentThread postId={post.id} postAuthorId={post.authorId} />
        </>
      ) : null}
    </div>
  );
}
