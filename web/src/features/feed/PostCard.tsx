import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { api, qk, type Person, type Post, type Space } from '@/data/api';
import { Avatar, useToast } from '@/ui';
import { keptRepo } from '@/data/device/db';
import { BookmarkIcon, CommentIcon, HeartIcon } from '@/app/shell/icons';
import { PostBody } from './PostBody';
import { usePostSheets } from './postSheets';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { snippetOf } from './snippet';

const act = 'flex min-h-11 items-center gap-1.5 rounded-full bg-transparent px-2.5 text-[15px] font-semibold text-muted';

export function PostCard({ post, author, space }: { post: Post; author: Person; space?: Space }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { openComments, openLikers } = usePostSheets();
  const openPerson = usePersonSheet((s) => s.open);
  // Hearts are private. On someone else's post you see only your own heart (filled or blank), never a count.
  // On your own post the heart shows how many, and opens who. Each heart is kept with who and when for ranking later.
  const [liked, setLiked] = useState(!!post.liked);
  const kept = useLiveQuery(() => keptRepo.ids(), [], [] as string[]).includes(post.id);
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

  return (
    <article className="mt-3 rounded-[20px] border border-line bg-paper px-4 pb-1.5 pt-4">
      <header className="flex items-center gap-3">
        <button type="button" onClick={() => openPerson(post.authorId)} aria-label={`About ${author.name}`} className="flex-none rounded-full bg-transparent p-0">
          <Avatar a={author.avatar} label={author.name} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="m-0 font-bold"><button type="button" onClick={() => openPerson(post.authorId)} className="bg-transparent p-0 font-bold text-ink">{author.name}<span aria-hidden="true" className="ml-1 text-muted">›</span></button>{post.mood ? <span className="font-medium text-muted"> · feeling {post.mood.toLowerCase()}</span> : null}</p>
          <p className="m-0 flex items-center gap-1.5 text-sm text-muted">
            {space ? <span aria-hidden="true" className="size-2 flex-none rounded-full border border-ink" style={{ background: space.colour }} /> : null}
            {space ? <span className="truncate font-semibold">{space.title}</span> : null}
            {space ? <span aria-hidden="true">·</span> : null}
            <span className="flex-none">{post.ago}</span>
          </p>
        </div>
      </header>

      <PostBody post={post} />

      <footer className="-ml-2.5 mt-1.5 flex items-center gap-0.5">
        <button type="button" aria-pressed={liked} aria-label={liked ? 'Liked. Tap to undo' : 'Like this post'} onClick={() => void like()} className={act}>
          <HeartIcon filled={liked} />
        </button>
        {post.mine ? (
          // your own post: the number of likes, which opens who liked it
          <button
            type="button"
            disabled={likes === 0}
            aria-label={likes === 0 ? 'No likes yet' : `${likes === 1 ? '1 like' : `${likes} likes`}. See who`}
            onClick={() => openLikers(post.id)}
            className={`${act} -ml-2 min-w-7 !px-1.5 disabled:opacity-100`}
          >
            {likes > 0 ? <span>{likes}</span> : null}
          </button>
        ) : null}
        <button type="button" aria-label={`Comments${post.commentCount ? ', ' + post.commentCount : ''}`} onClick={() => openComments(post.id)} className={act}>
          <CommentIcon />
          {post.commentCount ? <span>{post.commentCount}</span> : null}
        </button>
        {!post.mine ? (
          <button
            type="button"
            aria-pressed={kept}
            aria-label={kept ? 'Kept in your notes' : 'Keep in your notes'}
            onClick={async () => {
              if (kept) return;
              await keptRepo.keep(post.id, `${snippetOf(post, 60)} (from ${author.name})`);
              say('Kept in your notes. Private to you.');
            }}
            className={act}
          >
            <BookmarkIcon filled={kept} />
            <span>{kept ? 'Kept' : 'Keep'}</span>
          </button>
        ) : null}
      </footer>
    </article>
  );
}
