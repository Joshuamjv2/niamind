import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Post, type SendLine } from '@/data/api';
import { Button, Chip, useToast } from '@/ui';
import { PickFriends, andNames } from '@/features/people/PickFriends';
import { SEND_LINES } from './sendLines';

/** The top of the share sheet: your friends' faces. Tap one (or a few), pick a ready line if you like, send. */
export function SendToFriends({ post, onSent }: { post: Post; onSent: () => void }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const { data: already = [] } = useQuery({ queryKey: qk.sentTo(post.id), queryFn: () => api.sentTo(post.id) });
  const [picked, setPicked] = useState<string[]>([]);
  const [line, setLine] = useState<SendLine | null>(null);
  const [busy, setBusy] = useState(false);
  const friends = (circle?.friends ?? []).filter((f) => f.id !== post.authorId);
  if (!friends.length) return null;

  const names = friends.filter((f) => picked.includes(f.id)).map((f) => f.name);
  const send = async () => {
    setBusy(true);
    try {
      await api.sendPost(post.id, picked, line ?? undefined);
      await qc.cancelQueries({ queryKey: qk.sentTo(post.id) }); // an answer from before this doesn't count
      void qc.invalidateQueries({ queryKey: qk.sentTo(post.id) });
      onSent();
      say(`Sent to ${andNames(names)}.`);
    } catch {
      say('Could not send that. Try again.');
      setBusy(false);
    }
  };

  return (
    <div className="mb-3 border-b border-dashed border-line pb-4">
      <PickFriends friends={friends} already={already} picked={picked} onChange={setPicked} busy={busy} />
      {picked.length ? (
        <>
          <div role="group" aria-label="Add a line" className="mt-3 flex flex-wrap gap-2">
            {(Object.keys(SEND_LINES) as SendLine[]).map((k) => (
              <Chip key={k} pressed={line === k} onClick={() => setLine(line === k ? null : k)}>
                {SEND_LINES[k]}
              </Chip>
            ))}
          </div>
          <Button className="mt-4 w-full" disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : `Send to ${andNames(names)}`}
          </Button>
        </>
      ) : null}
    </div>
  );
}
