import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Post, type SendLine } from '@/data/api';
import { Avatar, Button, Chip, useToast } from '@/ui';
import { CheckIcon } from '@/app/shell/icons';
import { SEND_LINES } from './sendLines';

const MAX = 10;
const FITS = 5; // more faces than this don't fit across a phone: a search box appears
const and = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : names.length > 3
      ? `${names.length} friends`
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The top of the share sheet: your friends' faces. Tap one (or a few), pick a ready line if you like, send. */
export function SendToFriends({ post, onSent }: { post: Post; onSent: () => void }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const { data: already = [] } = useQuery({ queryKey: qk.sentTo(post.id), queryFn: () => api.sentTo(post.id) });
  const [picked, setPicked] = useState<string[]>([]);
  const [line, setLine] = useState<SendLine | null>(null);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const friends = (circle?.friends ?? []).filter((f) => f.id !== post.authorId);
  if (!friends.length) return null;

  const names = friends.filter((f) => picked.includes(f.id)).map((f) => f.name);
  const has = (n: string) => n.toLowerCase().includes(find.trim().toLowerCase());
  const shown = friends.filter((f) => has(f.name) || has(f.handle));
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX ? [...p, id] : p));
  const send = async () => {
    setBusy(true);
    try {
      await api.sendPost(post.id, picked, line ?? undefined);
      await qc.cancelQueries({ queryKey: qk.sentTo(post.id) }); // an answer from before this doesn't count
      void qc.invalidateQueries({ queryKey: qk.sentTo(post.id) });
      onSent();
      say(`Sent to ${and(names)}.`);
    } catch {
      say('Could not send that. Try again.');
      setBusy(false);
    }
  };

  return (
    <div className="mb-3 border-b border-dashed border-line pb-4">
      {friends.length > FITS ? (
        <input
          className="nm-field mb-1.5"
          type="search"
          aria-label="Find a friend"
          placeholder="Find a friend"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
      ) : null}
      {shown.length ? null : <p className="nm-muted m-0 py-4">Nobody by that name.</p>}
      <ul
        aria-label="Send to a friend"
        className="nm-scroll -mx-5 m-0 flex list-none gap-1.5 overflow-x-auto px-4 pb-1 pt-1.5"
      >
        {shown.map((f) => {
          const sent = already.includes(f.id);
          const on = picked.includes(f.id);
          return (
            <li key={f.id} className="flex-none">
              <button
                type="button"
                aria-pressed={sent ? undefined : on}
                aria-label={sent ? `${f.name}, sent` : f.name}
                disabled={sent || busy}
                onClick={() => toggle(f.id)}
                className="grid w-[74px] justify-items-center gap-1.5 bg-transparent p-0 pt-1 text-ink"
              >
                <span
                  className={[
                    'relative rounded-full',
                    on ? 'shadow-[0_0_0_3px_var(--color-teal)]' : '',
                    sent ? 'opacity-50' : '',
                  ].join(' ')}
                >
                  <Avatar a={f.avatar} size={60} />
                  {on ? (
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -right-1 grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-teal text-white"
                    >
                      <CheckIcon />
                    </span>
                  ) : null}
                </span>
                <span
                  className={['w-full truncate text-center text-sm', on ? 'font-extrabold' : 'font-semibold'].join(' ')}
                >
                  {f.name}
                </span>
                {sent ? (
                  <span aria-hidden="true" className="-mt-1.5 text-[13px] font-semibold text-muted">
                    Sent
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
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
            {busy ? 'Sending…' : `Send to ${and(names)}`}
          </Button>
        </>
      ) : null}
    </div>
  );
}
