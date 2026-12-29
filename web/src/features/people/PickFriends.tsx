import { useState } from 'react';
import type { Person } from '@/data/api';
import { CheckIcon } from '@/app/shell/icons';
import { Avatar } from '@/ui';

const MAX = 10;
const FITS = 5; // more faces than this don't fit across a phone: a search box appears

export const andNames = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : names.length > 3
      ? `${names.length} friends`
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** Your friends' faces in a row, to tap one or a few. Whoever has it already says so. */
export function PickFriends({
  friends,
  already,
  picked,
  onChange,
  busy,
}: {
  friends: Person[];
  already: string[];
  picked: string[];
  onChange: (picked: string[]) => void;
  busy: boolean;
}) {
  const [find, setFind] = useState('');
  const has = (n: string) => n.toLowerCase().includes(find.trim().toLowerCase());
  const shown = friends.filter((f) => has(f.name) || has(f.handle));
  const toggle = (id: string) =>
    onChange(picked.includes(id) ? picked.filter((x) => x !== id) : picked.length < MAX ? [...picked, id] : picked);
  return (
    <>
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
    </>
  );
}
