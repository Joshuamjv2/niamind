import { useState, type MouseEvent } from 'react';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, qk, type Person, type Post, type Space } from '@/data/api';
import { Avatar, useToast } from '@/ui';
import { PhotoViewer, viewerSource } from '@/ui/PhotoViewer';
import { BookmarkIcon, CommentIcon, HeartIcon } from '@/app/shell/icons';
import { PostBody } from './PostBody';
import { usePostSheets } from './postSheets';
import { OwnPostMenu } from './OwnPostMenu';
import { usePersonSheet } from '@/features/people/personSheetStore';

const act = 'flex min-h-11 items-center gap-1.5 rounded-full bg-transparent px-2.5 text-[15px] font-semibold text-muted';

/** Tapping on a post's words (not its buttons, player or photos) opens it full screen. */
const opensPost = (e: MouseEvent) => !(e.target as HTMLElement).closest('button, a, input, audio, [role="button"]');

export function PostCard({ post, author, space, full = false }: { post: Post; author: Person; space?: Space; full?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const say = useToast((s) => s.say);
  const { openLikers } = usePostSheets();
  const [kept, setKept] = useState(!!post.kept);
  const [photo, setPhoto] = useState<number | null>(null);
  const name = post.mine ? 'You' : author.name;
  const open = () => void navigate({ to: '/posts/$id', params: { id: post.id } });
  const openPerson = usePersonSheet((s) => s.open);
  // Hearts are private. On someone else's post you see only your own heart (filled or blank), never a count.
  // On your own post the heart shows how many, and opens who. Each heart is kept with who and when for ranking later.
  const [liked, setLiked] = useState(!!post.liked);
  const likes = post.likeCount ?? 0;

  const like = async () => {
    const next = !liked;
    setLiked(next);
    try {
      await api.likePost(post.id, next);
      void qc.invalidateQueries({ queryKey: ['feed'] });
      if (post.mine) void qc.invalidateQueries({ queryKey: qk.myPosts });
    } catch {
      setLiked(!next);
      say('Could not save that. Try again.');
    }
  };

  const keep = async () => {
    const next = !kept;
    setKept(next);
    try {
      await api.keepPost(post.id, next);
      void qc.invalidateQueries({ queryKey: qk.kept });
    } catch {
      setKept(!next);
      say('Could not save that. Try again.');
    }
  };

  return (
    <article className={['mt-3 rounded-[20px] border border-line bg-paper px-4 pb-1.5 pt-4', full ? '' : 'cursor-pointer'].join(' ')} onClick={full ? undefined : (e) => opensPost(e) && open()}>
      <header className="flex items-center gap-3">
        <button type="button" onClick={() => openPerson(post.authorId)} aria-label={post.mine ? 'You' : `About ${author.name}`} className="flex-none rounded-full bg-transparent p-0">
          <Avatar a={author.avatar} label={name} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="m-0 font-bold"><button type="button" onClick={() => openPerson(post.authorId)} className="bg-transparent p-0 font-bold text-ink">{name}<span aria-hidden="true" className="ml-1 text-muted">›</span></button>{post.mood ? <span className="font-medium text-muted"> · feeling {post.mood.toLowerCase()}</span> : null}</p>
          <p className="m-0 flex items-center gap-1.5 text-sm text-muted">
            {space ? <span aria-hidden="true" className="size-2 flex-none rounded-full border border-ink" style={{ background: space.colour }} /> : null}
            {space ? <span className="truncate font-semibold">{space.title}</span> : null}
            {space ? <span aria-hidden="true">·</span> : null}
            {full ? <span className="flex-none">{post.ago}</span> : <Link to="/posts/$id" params={{ id: post.id }} className="flex-none text-muted no-underline" aria-label={`Open the post, ${post.ago}`}>{post.ago}</Link>}
            {post.mine && post.private ? <span className="flex-none font-semibold">· Only me</span> : null}
          </p>
        </div>
        {post.mine ? (
          <OwnPostMenu
            post={post}
            // its own page has nothing left to show once it's gone: back to where you came from
            onGone={full ? () => (window.history.length > 1 ? router.history.back() : void navigate({ to: '/' })) : undefined}
          />
        ) : null}
      </header>

      <PostBody post={post} full={full} onPhoto={setPhoto} />
      {post.photos?.length ? (
        <PhotoViewer
          photos={post.photos.map((m, i) => ({ key: m.id, ...viewerSource(m.variants), alt: m.alt_text || `Photo ${i + 1} of ${post.photos!.length}, from ${name === 'You' ? 'your' : `${name}’s`} post` }))}
          index={photo}
          onIndex={setPhoto}
        />
      ) : null}

      <footer className="-ml-2.5 mt-1.5 flex items-center gap-0.5">
        <button type="button" aria-pressed={liked} aria-label={liked ? 'Liked. Tap to undo' : 'Like this post'} title={liked ? 'Liked' : 'Like'} onClick={() => void like()} className={act}>
          <HeartIcon filled={liked} />
        </button>
        {post.mine ? (
          // your own post: the number of likes, which opens who liked it
          <button
            type="button"
            disabled={likes === 0}
            aria-label={likes === 0 ? 'No likes yet' : `${likes === 1 ? '1 like' : `${likes} likes`}. See who`}
            title={likes === 0 ? undefined : 'See who liked it'}
            onClick={() => openLikers(post.id)}
            className={`${act} -ml-2 min-w-7 !px-1.5 disabled:opacity-100`}
          >
            {likes > 0 ? <span>{likes}</span> : null}
          </button>
        ) : null}
        <button
          type="button"
          aria-label={`Comments${post.commentCount ? ', ' + post.commentCount : ''}`}
          title="Comments"
          onClick={() => (full ? document.getElementById('comments')?.scrollIntoView({ behavior: 'smooth' }) : void navigate({ to: '/posts/$id', params: { id: post.id }, hash: 'comments' }))}
          className={act}
        >
          <CommentIcon />
          {post.commentCount ? <span>{post.commentCount}</span> : null}
        </button>
        {!post.mine ? (
          <button type="button" aria-pressed={kept} aria-label={kept ? 'Kept. Tap to let go' : 'Keep'} title={kept ? 'Kept' : 'Keep'} onClick={() => void keep()} className={act}>
            <BookmarkIcon filled={kept} />
          </button>
        ) : null}
      </footer>
    </article>
  );
}
