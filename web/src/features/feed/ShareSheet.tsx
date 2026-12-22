import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, qk, type Post } from '@/data/api';
import { Sheet, useToast } from '@/ui';
import { LinkIcon, SaveIcon, ShareIcon, StopIcon } from '@/app/shell/icons';
import { SendToFriends } from './SendToFriends';
import { env } from '@/lib/env';

const row =
  'flex min-h-12 w-full items-center gap-3 border-b border-dashed border-line bg-transparent px-1 text-left text-[16px] font-bold last:border-b-0';
const ring = 'grid size-9 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-cream';

/** Where a shared post lives: niamind.com/posts/<id>, and its picture (from the API, so the app may fetch it). */
const shareUrl = (id: string) => `${env.siteUrl}/posts/${id}`;
/** the biggest size of a post's first photo */
const photoUrl = (post: Post) => {
  const v = [...(post.photos?.[0]?.variants ?? [])].sort((a, b) => b.width - a.width)[0];
  return v?.url ?? null;
};

/**
 * Share a post: to friends inside Niamind, or outside with the phone's own share sheet, the link, or its picture.
 * Others' posts go out as "From someone in <space>"; on your own you choose, and you can stop sharing.
 */
export function ShareSheet({
  post,
  spaceTitle,
  open,
  onClose,
}: {
  post: Post;
  spaceTitle?: string;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [named, setNamed] = useState(!!post.shareNamed);
  const [busy, setBusy] = useState(false);
  const where = spaceTitle ?? 'a space';
  const url = shareUrl(post.id);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.post(post.id) }),
      qc.invalidateQueries({ queryKey: ['feed'] }),
      qc.invalidateQueries({ queryKey: qk.myPosts }),
    ]);
  // puts its page up (and, on someone else's post, counts you once for its author)
  const record = () => api.sharePost(post.id, post.mine ? named : undefined).then(refresh);

  const shareOut = async () => {
    const recorded = record();
    try {
      // straight away, while the tap still counts: phones only open their share sheet from a tap
      await navigator.share({ url });
      await recorded;
      onClose();
    } catch (e) {
      await recorded.catch(() => undefined);
      if ((e as Error)?.name !== 'AbortError') say('That did not work. Try again.');
    }
  };

  const copy = async () => {
    try {
      await Promise.all([record(), navigator.clipboard.writeText(url)]);
      onClose();
      say('Link copied.');
    } catch {
      say('That did not work. Try again.');
    }
  };

  const saveImage = async () => {
    setBusy(true);
    try {
      await record();
      const src = photoUrl(post);
      if (!src) throw new Error('no photo');
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error('photo');
        const blob = await res.blob();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `niamind-photo.${blob.type.split('/')[1] ?? 'jpg'}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
        say('Saved.');
      } catch {
        window.open(src, '_blank', 'noopener'); // the photo's host may not allow fetching it: open it to save from there
      }
      onClose();
    } catch {
      say('Could not save the photo. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    try {
      await api.stopSharing(post.id);
      await refresh();
      onClose();
      say('Stopped. Its link no longer opens.');
    } catch {
      say('That did not work. Try again.');
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={post.mine ? 'Share your post' : 'Share this post'}>
      <SendToFriends post={post} onSent={onClose} />
      {post.mine ? (
        <label className="mb-1 flex min-h-12 items-center gap-3 text-[16px] font-bold">
          <input
            type="checkbox"
            className="size-5 flex-none accent-teal"
            checked={named}
            onChange={(e) => setNamed(e.target.checked)}
          />
          Show my name
        </label>
      ) : (
        <p className="nm-muted m-0 mb-2 text-sm">Outside Niamind it shows as “From someone in {where}”.</p>
      )}
      <div className="flex flex-col">
        {canNativeShare ? (
          <button type="button" className={row + ' text-ink'} onClick={() => void shareOut()}>
            <span aria-hidden="true" className={ring}>
              <ShareIcon size={18} />
            </span>
            Share outside Niamind
          </button>
        ) : null}
        <button type="button" className={row + ' text-ink'} onClick={() => void copy()}>
          <span aria-hidden="true" className={ring}>
            <LinkIcon />
          </span>
          Copy link
        </button>
        {photoUrl(post) ? (
          <button type="button" className={row + ' text-ink'} disabled={busy} onClick={() => void saveImage()}>
            <span aria-hidden="true" className={ring}>
              <SaveIcon />
            </span>
            {busy ? 'Saving…' : 'Save photo'}
          </button>
        ) : null}
        {post.mine && post.shared ? (
          <button type="button" className={row + ' text-rust-deep'} onClick={() => void stop()}>
            <span aria-hidden="true" className={ring}>
              <StopIcon />
            </span>
            Stop sharing
          </button>
        ) : null}
      </div>
    </Sheet>
  );
}
