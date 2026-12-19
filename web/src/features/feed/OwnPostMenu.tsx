import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, qk, type Post } from '@/data/api';
import { Button, QuickMenu, Sheet, useToast } from '@/ui';

/** The ⋮ on your own post, in the feed and on its own page: keep it to yourself or put it back, or delete it. */
export function OwnPostMenu({ post, onGone }: { post: Post; onGone?: () => void }) {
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
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
      </button>
      <QuickMenu
        open={sheet === 'menu'}
        onClose={() => setSheet((s) => (s === 'menu' ? null : s))}
        title="Your post"
        actions={[
          { label: post.private ? 'Make public' : 'Make private', onSelect: () => void setPrivate(!post.private) },
          { label: 'Delete', danger: true, onSelect: () => setSheet('delete') },
        ]}
      />
      <Sheet open={sheet === 'delete'} onClose={() => setSheet(null)} title="Delete this post?">
        <div className="flex gap-2.5">
          <Button variant="secondary" className="flex-1" onClick={() => setSheet(null)}>Keep it</Button>
          <Button className="flex-1 !bg-rust-deep" disabled={busy} onClick={() => void remove()}>Delete</Button>
        </div>
      </Sheet>
    </span>
  );
}
