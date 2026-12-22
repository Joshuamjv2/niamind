import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, qk, type Post } from '@/data/api';
import { Button, QuickMenu, Sheet, useToast } from '@/ui';

/**
 * The ⋮ on your own post, in the feed and on its own page: share it, turn comments off, say whether others may
 * share it, keep it to yourself or put it back, or delete it.
 */
export function OwnPostMenu({ post, onGone, onShare }: { post: Post; onGone?: () => void; onShare?: () => void }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [sheet, setSheet] = useState<null | 'menu' | 'delete'>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['feed'] }),
      qc.invalidateQueries({ queryKey: qk.myPosts }),
      qc.invalidateQueries({ queryKey: qk.post(post.id) }),
    ]);

  const setPrivate = async (on: boolean) => {
    try {
      await api.setPostPrivate(post.id, on);
      await refresh();
      say(on ? 'Only you can see it now.' : 'Back in the space.');
    } catch {
      say('That did not work. Try again.');
    }
  };

  const change = async (c: { commentsOff?: boolean; shareOpen?: boolean; pinned?: boolean }, done: string) => {
    try {
      await api.updatePost(post.id, c);
      await refresh();
      void qc.invalidateQueries({ queryKey: ['person-posts'] });
      say(done);
    } catch (e) {
      say(
        (e as { code?: string; message?: string })?.code === 'too_many_pins' ||
          (e as Error)?.message === 'too_many_pins'
          ? 'You can pin 2 posts. Unpin one first.'
          : 'That did not work. Try again.',
      );
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.removePost(post.id);
      setSheet(null);
      qc.removeQueries({ queryKey: qk.post(post.id) });
      onGone?.();
      await Promise.all([qc.invalidateQueries({ queryKey: ['feed'] }), qc.invalidateQueries({ queryKey: qk.myPosts })]);
      say('Deleted. It’s gone from the space.');
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // inside a post that opens on a tap: nothing in here should open it
  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label="More for your post"
        title="More"
        aria-haspopup="dialog"
        onClick={() => setSheet('menu')}
        className="-mr-2 grid size-11 flex-none place-items-center rounded-full bg-transparent text-muted"
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      <QuickMenu
        open={sheet === 'menu'}
        onClose={() => setSheet((s) => (s === 'menu' ? null : s))}
        title="Your post"
        actions={[
          ...(onShare && post.canShare ? [{ label: 'Share…', onSelect: onShare }] : []),
          ...(post.private
            ? []
            : [
                post.pinned
                  ? { label: 'Unpin from your profile', onSelect: () => void change({ pinned: false }, 'Unpinned.') }
                  : {
                      label: 'Pin to your profile',
                      onSelect: () => void change({ pinned: true }, 'Pinned to your profile.'),
                    },
              ]),
          post.commentsOff
            ? { label: 'Turn on comments', onSelect: () => void change({ commentsOff: false }, 'Comments are on.') }
            : {
                label: 'Turn off comments',
                onSelect: () => void change({ commentsOff: true }, 'Comments are off. What was said stays.'),
              },
          ...(post.private
            ? []
            : [
                {
                  label: 'Let others share it',
                  on: post.shareOpen !== false,
                  onSelect: () =>
                    void change(
                      { shareOpen: post.shareOpen === false },
                      post.shareOpen === false ? 'Others can share it now.' : 'Only you can share it now.',
                    ),
                },
              ]),
          { label: post.private ? 'Make public' : 'Make private', onSelect: () => void setPrivate(!post.private) },
          { label: 'Delete', danger: true, onSelect: () => setSheet('delete') },
        ]}
      />
      <Sheet open={sheet === 'delete'} onClose={() => setSheet(null)} title="Delete this post?">
        <div className="flex gap-2.5">
          <Button variant="secondary" className="flex-1" onClick={() => setSheet(null)}>
            Keep it
          </Button>
          <Button className="flex-1 !bg-rust-deep" disabled={busy} onClick={() => void remove()}>
            Delete
          </Button>
        </div>
      </Sheet>
    </span>
  );
}
