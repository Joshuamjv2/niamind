import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Comment } from '@/data/api';
import { Avatar, Button, Sheet, useToast } from '@/ui';
import { CloseIcon, HeartIcon } from '@/app/shell/icons';
import { usePostSheets } from './postSheets';
import { snippetOf } from './snippet';
import { every, useLive, watchPost } from '@/data/live';

const thread = 'ml-[18px] border-l-2 border-ink/20 pl-3.5';
const pill = 'rounded-full border-[1.5px] border-ink px-2 text-[11px] font-bold';

function CommentRow({ c, reply, postAuthorId }: { c: Comment; reply?: boolean; postAuthorId: string }) {
  const you = c.authorId === 'me';
  return (
    <div className={['flex gap-2.5 py-2', reply ? thread : ''].join(' ')}>
      <span className="flex-none self-start"><Avatar a={c.author.avatar} label={c.author.name} size={reply ? 30 : 38} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 flex-wrap items-center gap-1.5">
          <span className="text-[15px] font-bold">{you ? 'You' : c.author.name}</span>
          {!you && c.authorId === postAuthorId ? <span className={pill + ' bg-mustard'}>Author</span> : null}
          <span className="nm-muted text-[13px]">{c.ago}</span>
        </div>
        <p className="m-0 mt-1 rounded-[4px_16px_16px_16px] border-[1.5px] border-ink bg-paper px-3 py-2 text-base leading-snug [overflow-wrap:anywhere]">{c.text}</p>
      </div>
      <CommentHeart c={c} />
    </div>
  );
}

/** A private heart on a comment or reply. Only the person who wrote it sees how many. */
function CommentHeart({ c }: { c: Comment }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [liked, setLiked] = useState(!!c.liked);
  const [count, setCount] = useState(c.likeCount);
  const toggle = async () => {
    const next = !liked;
    setLiked(next);
    if (count !== undefined) setCount(count + (next ? 1 : -1));
    try {
      await api.likeComment(c.id, next);
      void qc.invalidateQueries({ queryKey: qk.comments(c.postId) });
    } catch {
      setLiked(!next);
      if (count !== undefined) setCount(count);
      say('Could not save that. Try again.');
    }
  };
  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={liked ? 'Liked. Tap to undo' : 'Like this comment'}
      onClick={() => void toggle()}
      className="flex min-h-11 min-w-11 flex-none flex-col items-center justify-start gap-0.5 self-start bg-transparent pt-6 text-[12px] font-semibold text-muted"
    >
      <HeartIcon filled={liked} />
      {count ? <span>{count}</span> : null}
    </button>
  );
}

/** Comments. "Reply" under one opens every reply and the box to answer, in one tap. Your own comment goes at the bottom. */
export function CommentsSheet() {
  const { comments: postId, close } = usePostSheets();
  const { data: post } = useQuery({ queryKey: qk.post(postId ?? ''), queryFn: () => api.post(postId!), enabled: !!postId });
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [openRoot, setOpenRoot] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [newText, setNewText] = useState('');
  const on = useLive((s) => s.on);
  useEffect(() => {
    // while the comments are open, the server tells us when one is added
    watchPost(postId ?? null);
    return () => watchPost(null);
  }, [postId]);
  const { data } = useQuery({ queryKey: qk.comments(postId ?? ''), queryFn: () => api.comments(postId!), enabled: !!postId, refetchInterval: postId ? every(on, 3000) : false });
  const all = data?.comments ?? [];
  const roots = all.filter((c) => !c.parent);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: qk.comments(postId!) }), qc.invalidateQueries({ queryKey: ['feed'] }), qc.invalidateQueries({ queryKey: qk.myPosts })]);
  const onClose = () => {
    setOpenRoot(null);
    setReplyText('');
    setNewText('');
    close();
  };

  const sendNew = async () => {
    if (!post || !newText.trim()) return;
    await api.addComment(post.id, newText);
    setNewText('');
    await refresh();
    say('Posted. If someone replies, you’ll see it here.');
  };
  const sendReply = async (root: string) => {
    if (!post || !replyText.trim()) return;
    await api.addComment(post.id, replyText, root);
    setReplyText('');
    await refresh();
  };

  const title = roots.length === 0 ? 'Comments' : roots.length === 1 ? '1 comment' : `${roots.length} comments`;

  return (
    <Sheet
      open={!!postId && !!post}
      onClose={onClose}
      title={title}
      size="tall"
      footer={
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void sendNew(); }}>
          <input className="nm-field min-w-0 flex-1 !rounded-full !px-4" aria-label="Your comment" placeholder="Add your comment" value={newText} onChange={(e) => setNewText(e.target.value)} />
          <Button type="submit" disabled={!newText.trim()} className="px-5">Post</Button>
        </form>
      }
    >
      {post ? (
        <p className="m-0 mb-2.5 rounded-2xl border-[1.5px] border-ink bg-paper px-3 py-2.5 text-sm leading-snug">
          <span className="font-bold">{post.mine ? 'You' : post.author.name}</span>
          <span className="text-muted"> · </span>
          {snippetOf(post)}
        </p>
      ) : null}
      {roots.length === 0 ? <p className="nm-muted my-4 text-base">No comments yet. Start one below.</p> : null}
      {roots.map((r) => {
        const kids = all.filter((c) => c.parent === r.id);
        const isOpen = openRoot === r.id;
        const name = r.authorId === 'me' ? 'the conversation' : r.author.name;
        return (
          <div key={r.id}>
            <CommentRow c={r} postAuthorId={post?.authorId ?? ''} />
            {!isOpen ? (
              <div className={thread + ' pb-3'}>
                <button
                  type="button"
                  aria-label={`Reply to ${r.authorId === 'me' ? 'your comment' : r.author.name}${kids.length ? `, and see ${kids.length === 1 ? '1 reply' : `${kids.length} replies`}` : ''}`}
                  onClick={() => { setOpenRoot(r.id); setReplyText(''); }}
                  className="min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink"
                >
                  {kids.length ? `Reply · ${kids.length === 1 ? '1 reply' : `${kids.length} replies`}` : 'Reply'}
                </button>
              </div>
            ) : (
              <>
                {kids.map((k) => <CommentRow key={k.id} c={k} reply postAuthorId={post?.authorId ?? ''} />)}
                <form className={thread + ' flex items-center gap-1.5 pb-3'} onSubmit={(e) => { e.preventDefault(); void sendReply(r.id); }}>
                  <input autoFocus className="nm-field min-w-0 flex-1 !rounded-full !px-3.5 !py-2 text-[15px]" aria-label={`Reply to ${name}`} placeholder={`Reply to ${name}`} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                  <Button type="submit" disabled={!replyText.trim()} className="!min-h-10 px-3.5 text-sm">Reply</Button>
                  <button type="button" aria-label="Hide replies" onClick={() => setOpenRoot(null)} className="grid h-10 w-9 flex-none place-items-center bg-transparent"><CloseIcon /></button>
                </form>
              </>
            )}
          </div>
        );
      })}
    </Sheet>
  );
}
