import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Comment } from '@/data/api';
import { Avatar, Button, QuickMenu, useToast, PersonName } from '@/ui';
import { CloseIcon, HeartIcon } from '@/app/shell/icons';
import { every, useLive, watchPost } from '@/data/live';
import { useSafety } from '@/features/safety/safetyStore';
import { Emojied } from '@/features/emoji/Emojied';
import { EmojiButton, EmojiPanel } from '@/features/emoji/EmojiPanel';
import { InBox } from '@/features/emoji/inBox';
import { useWithCodes } from '@/features/emoji/data';

/** The space this thread is in, when you look after it: its keepers can take a commenter out of it. */
const KeptSpace = createContext<{ id: string; title: string } | null>(null);

const thread = 'ml-[18px] border-l-2 border-ink/20 pl-3.5';
const pill = 'rounded-full border-[1.5px] border-ink px-2 text-[11px] font-bold';

function CommentRow({ c, reply, postAuthorId }: { c: Comment; reply?: boolean; postAuthorId: string }) {
  const you = c.authorId === 'me';
  return (
    <div className={['flex gap-2.5 py-2', reply ? thread : ''].join(' ')}>
      <span className="flex-none self-start">
        <Avatar a={c.author.avatar} label={c.author.name} size={reply ? 30 : 38} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 flex-wrap items-center gap-1.5">
          <span className="text-[15px] font-bold">{you ? 'You' : <PersonName p={c.author} />}</span>
          {!you && c.authorId === postAuthorId ? <span className={pill + ' bg-mustard'}>Author</span> : null}
          <span className="nm-muted text-[13px]">{c.ago}</span>
        </div>
        <p className="m-0 mt-1 rounded-[4px_16px_16px_16px] border-[1.5px] border-ink bg-paper px-3 py-2 text-base leading-snug [overflow-wrap:anywhere]">
          <Emojied text={c.text} />
        </p>
      </div>
      <CommentHeart c={c} />
      <CommentMenu c={c} canRemove={you || postAuthorId === 'me'} />
    </div>
  );
}

/**
 * A comment's ⋮. Yours, or any on your post: take it down (its replies go with it), and nobody is told.
 * Someone else's: report it, or block them.
 */
function CommentMenu({ c, canRemove }: { c: Comment; canRemove: boolean }) {
  const { openReport, openBlock, openRemove } = useSafety();
  const kept = useContext(KeptSpace);
  const mine = c.authorId === 'me';
  const about = { id: c.authorId, name: c.author.name };
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [open, setOpen] = useState(false);
  const remove = async () => {
    try {
      await api.removeComment(c.id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.comments(c.postId) }),
        qc.invalidateQueries({ queryKey: ['feed'] }),
        qc.invalidateQueries({ queryKey: qk.post(c.postId) }),
      ]);
      say('Removed.');
    } catch {
      say('That did not work. Try again.');
    }
  };
  return (
    <>
      <button
        type="button"
        aria-label={`More for ${c.authorId === 'me' ? 'your comment' : `${c.author.name}’s comment`}`}
        title="More"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="-ml-2 grid min-h-11 w-8 flex-none place-items-start justify-center self-start bg-transparent pt-6 text-muted"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      <QuickMenu
        open={open}
        onClose={() => setOpen(false)}
        title={mine ? 'Your comment' : `${c.author.name}’s comment`}
        actions={[
          ...(mine
            ? []
            : [
                { label: 'Report this comment', onSelect: () => openReport({ kind: 'comment', id: c.id, about }) },
                ...(c.authorId === 'left'
                  ? []
                  : [{ label: `Block ${c.author.name}`, onSelect: () => openBlock(about) }]),
                ...(kept && c.authorId !== 'left'
                  ? [
                      {
                        label: `Remove ${c.author.name} from ${kept.title}`,
                        danger: true,
                        onSelect: () => openRemove({ space: kept, about }),
                      },
                    ]
                  : []),
              ]),
          ...(canRemove ? [{ label: 'Remove', danger: true, onSelect: () => void remove() }] : []),
        ]}
      />
    </>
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

/**
 * A post's comments, under the post itself. Replies stay folded behind "Reply · 2 replies" until you open them;
 * opening shows every reply and the box to answer, in one tap. Hearts on comments are private like on posts.
 */
export function CommentThread(props: {
  postId: string;
  postAuthorId: string;
  commentsOff?: boolean;
  keptSpace?: { id: string; title: string } | null;
}) {
  return (
    <KeptSpace.Provider value={props.keptSpace ?? null}>
      <Thread {...props} />
    </KeptSpace.Provider>
  );
}

function Thread({
  postId,
  postAuthorId,
  commentsOff = false,
}: {
  postId: string;
  postAuthorId: string;
  commentsOff?: boolean;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [openRoot, setOpenRoot] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [newText, setNewText] = useState('');
  const codes = useWithCodes();
  const [emojis, setEmojis] = useState<'new' | 'reply' | null>(null);
  const newBox = useRef<HTMLInputElement>(null);
  const replyBox = useRef<HTMLInputElement>(null);
  const on = useLive((s) => s.on);
  useEffect(() => {
    // while the comments are showing, the server tells us when one is added
    watchPost(postId);
    return () => watchPost(null);
  }, [postId]);
  const { data } = useQuery({
    queryKey: qk.comments(postId),
    queryFn: () => api.comments(postId),
    refetchInterval: every(on, 3000),
  });
  const all = data?.comments ?? [];
  const roots = all.filter((c) => !c.parent);
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.comments(postId) }),
      qc.invalidateQueries({ queryKey: ['feed'] }),
      qc.invalidateQueries({ queryKey: qk.myPosts }),
    ]);

  const sendNew = async () => {
    if (!newText.trim()) return;
    try {
      await api.addComment(postId, codes(newText));
      setNewText('');
      await refresh();
    } catch {
      say('Could not post that. Try again.');
    }
  };
  const sendReply = async (root: string) => {
    if (!replyText.trim()) return;
    try {
      await api.addComment(postId, codes(replyText), root);
      setReplyText('');
      await refresh();
    } catch {
      say('Could not post that. Try again.');
    }
  };

  return (
    <section aria-labelledby="comments-title" id="comments" className="mt-5">
      <h2 id="comments-title" className="nm-heading">
        {roots.length === 0 ? 'comments' : roots.length === 1 ? '1 comment' : `${roots.length} comments`}
      </h2>
      {roots.map((r) => {
        const kids = all.filter((c) => c.parent === r.id);
        const isOpen = openRoot === r.id;
        const name = r.authorId === 'me' ? 'the conversation' : r.author.name;
        return (
          <div key={r.id}>
            <CommentRow c={r} postAuthorId={postAuthorId} />
            {commentsOff && !kids.length ? null : commentsOff ? (
              <div className={thread}>
                {kids.map((k) => (
                  <CommentRow key={k.id} c={k} reply postAuthorId={postAuthorId} />
                ))}
              </div>
            ) : !isOpen ? (
              <div className={thread + ' pb-3'}>
                <button
                  type="button"
                  aria-label={`Reply to ${r.authorId === 'me' ? 'your comment' : r.author.name}${kids.length ? `, and see ${kids.length === 1 ? '1 reply' : `${kids.length} replies`}` : ''}`}
                  onClick={() => {
                    setOpenRoot(r.id);
                    setReplyText('');
                  }}
                  className="min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink"
                >
                  {kids.length ? `Reply · ${kids.length === 1 ? '1 reply' : `${kids.length} replies`}` : 'Reply'}
                </button>
              </div>
            ) : (
              <>
                {kids.map((k) => (
                  <CommentRow key={k.id} c={k} reply postAuthorId={postAuthorId} />
                ))}
                <form
                  className={thread + ' flex items-center gap-2.5 pb-3'}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendReply(r.id);
                  }}
                >
                  <EmojiButton
                    open={emojis === 'reply'}
                    onClick={() => setEmojis(emojis === 'reply' ? null : 'reply')}
                    className="-mr-1.5"
                  />
                  <input
                    ref={replyBox}
                    autoFocus
                    className="nm-field min-w-0 flex-1 !rounded-full !px-3.5 !py-2 text-base md:text-[15px]"
                    aria-label={`Reply to ${name}`}
                    placeholder={`Reply to ${name}`}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  <InBox box={() => replyBox.current} text={replyText} />
                  <Button type="submit" disabled={!replyText.trim()} className="!min-h-10 px-3.5 text-sm">
                    Reply
                  </Button>
                  <button
                    type="button"
                    aria-label="Hide replies"
                    onClick={() => setOpenRoot(null)}
                    className="grid h-10 w-9 flex-none place-items-center bg-transparent"
                  >
                    <CloseIcon />
                  </button>
                </form>
                {emojis === 'reply' ? (
                  <EmojiPanel into={() => replyBox.current} onClose={() => setEmojis(null)} className="mb-3 h-80" />
                ) : null}
              </>
            )}
          </div>
        );
      })}
      {commentsOff ? (
        <p className="m-0 mt-2 rounded-2xl border-[1.5px] border-dashed border-line px-4 py-3 text-center text-[15px] font-bold text-muted">
          Comments are off
        </p>
      ) : (
        <form
          className="mt-3 flex gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void sendNew();
          }}
        >
          <EmojiButton
            open={emojis === 'new'}
            onClick={() => setEmojis(emojis === 'new' ? null : 'new')}
            className="-mr-1"
          />
          <input
            ref={newBox}
            className="nm-field min-w-0 flex-1 !rounded-full !px-4"
            aria-label="Your comment"
            placeholder="Add a comment"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
          />
          <InBox box={() => newBox.current} text={newText} />
          <Button type="submit" disabled={!newText.trim()} className="px-5">
            Post
          </Button>
        </form>
      )}
      {emojis === 'new' && !commentsOff ? (
        <EmojiPanel into={() => newBox.current} onClose={() => setEmojis(null)} className="mt-2.5 h-80" />
      ) : null}
    </section>
  );
}
