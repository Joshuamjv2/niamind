import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Button, Sheet, useToast } from '@/ui';
import { spaceError } from './messages';

/** Taken out of this space by the people who look after it: never by whom. They can ask its keepers to let
 * them back, once. After a no the space is gone for them, so it never shows here. */
export function RemovedBox({ slug, title, state }: { slug: string; title: string; state: 'removed' | 'asked' }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api.appealRemoval(slug, note);
      setAsking(false);
      await qc.invalidateQueries({ queryKey: qk.space(slug) });
      say('Sent. The keepers will answer.');
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 font-bold">You were removed from this space.</p>
      {state === 'asked' ? (
        <p className="m-0 mt-1 text-[15px] text-muted">You asked to come back. The keepers will answer.</p>
      ) : null}
      {state === 'removed' ? (
        <Button className="mt-3" onClick={() => setAsking(true)}>
          Ask to come back
        </Button>
      ) : null}
      <Sheet open={asking} onClose={() => setAsking(false)} title={`Ask the keepers of ${title}`}>
        <textarea
          className="nm-field"
          rows={3}
          maxLength={500}
          aria-label="Add a few words (optional)"
          placeholder="Add a few words (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button className="mt-4 w-full" disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending…' : 'Send'}
        </Button>
      </Sheet>
    </div>
  );
}
