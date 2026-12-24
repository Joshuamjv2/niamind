import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { useSpaces } from './store';
import { useCreate } from '@/features/create/createStore';

const short = (s: Space) => s.title.split(',')[0];
const MORE = '__another__';

/** The space to use when none is picked yet: a favourite, else the first one you are in. */
export function useDefaultSpace(initial: string | null): { spaces: Space[]; fallback: string | null } {
  const favourites = useSpaces((s) => s.favourites);
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const fav = favourites.find((f) => spaces.some((s) => s.id === f));
  return { spaces, fallback: initial ?? fav ?? spaces[0]?.id ?? null };
}

/** Join first if needed: posting or opening a room in a space you are not in yet makes you a member. */
export function useEnsureJoined() {
  const qc = useQueryClient();
  return async (id: string, joined: Space[]) => {
    if (joined.some((s) => s.id === id)) return;
    await api.joinSpace(id);
    await qc.invalidateQueries({ queryKey: qk.spaces });
  };
}

type Props = { value: string | null; onChange: (id: string) => void; label?: string };

/** Pick from your spaces, or any open space (you join it when you post or open a room there). */
export function SpaceChoice({ value, onChange, label = 'In which space' }: Props) {
  const favourites = useSpaces((s) => s.favourites);
  const previewJoin = useCreate((s) => s.previewJoin);
  const { data: mine = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');
  const { data: found = [] } = useQuery({
    queryKey: qk.findSpaces(q),
    queryFn: () => api.findSpaces(q),
    enabled: more,
  });
  const others = found.filter((s) => s.status === 'open' && !s.private && !mine.some((m) => m.id === s.id));
  const sorted = [...mine].sort((a, b) => Number(!favourites.includes(a.id)) - Number(!favourites.includes(b.id)));
  const pickedOther = value && !mine.some((m) => m.id === value) ? found.find((s) => s.id === value) : undefined;

  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="nm-muted mb-1.5 p-0 text-[13px] font-bold">{label}</legend>
      {/* one dropdown, not a wall of buttons: your spaces (favourites first), then "Another space…" to find one */}
      <div className="relative">
        <select
          className="nm-field appearance-none pr-10 font-bold"
          aria-label={label}
          value={more ? MORE : (value ?? '')}
          onChange={(e) => {
            if (e.target.value === MORE) setMore(true);
            else {
              setMore(false);
              onChange(e.target.value);
            }
          }}
        >
          {!value && !more ? (
            <option value="" disabled>
              Choose a space
            </option>
          ) : null}
          {sorted.map((s) => (
            <option key={s.id} value={s.id}>
              {short(s)}
            </option>
          ))}
          {pickedOther ? <option value={pickedOther.id}>{short(pickedOther)}</option> : null}
          <option value={MORE}>Another space…</option>
        </select>
        <span aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink">
          ▾
        </span>
      </div>
      {pickedOther ? (
        <p className="nm-muted mb-0 mt-1.5 text-[13px]">You’ll join {short(pickedOther)} when you do this.</p>
      ) : null}
      {more ? (
        <div className="mt-2 rounded-2xl border-[1.5px] border-ink/20 bg-cream p-2">
          <input
            className="nm-field"
            aria-label="Find a space"
            placeholder="Find a space"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <ul className="m-0 mt-1 max-h-52 list-none overflow-y-auto p-0">
            {others.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={value === s.id}
                  onClick={() => {
                    setMore(false);
                    // a space with house rules is shown first; you join it there, then carry on
                    if (s.rules?.length) previewJoin(s, () => onChange(s.id));
                    else onChange(s.id);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-full bg-transparent px-3 text-left text-ink"
                >
                  <span className="font-semibold">{short(s)}</span>
                  <span className="nm-muted text-[13px]">You’ll join</span>
                </button>
              </li>
            ))}
            {others.length === 0 ? (
              <li className="nm-muted px-2 py-2 text-sm">
                {q ? 'Nothing by that name.' : 'You are in every open space.'}
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </fieldset>
  );
}
