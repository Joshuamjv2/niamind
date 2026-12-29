import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { SpaceBadge } from './SpaceBadge';
import { useSpaces } from './store';
import { useCreate } from '@/features/create/createStore';

const short = (s: Space) => s.title.split(',')[0];
/** fewer than this are all in view: nothing to search */
const SEARCH_FROM = 7;

/** Posts and rooms can go in it: approved, and enough people have joined. Anything else is never offered or picked. */
export const ready = (s: Space) => s.status === 'open' && !s.gathering;

/** The space to use when none is picked yet: a favourite, else the first one you are in. */
export function useDefaultSpace(initial: string | null): { spaces: Space[]; fallback: string | null } {
  const favourites = useSpaces((s) => s.favourites);
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const { data: found = [] } = useQuery({ queryKey: qk.findSpaces(''), queryFn: () => api.findSpaces('') });
  const open = spaces.filter(ready);
  const waiting = [...spaces, ...found].some((s) => s.id === initial && !ready(s));
  const fav = favourites.find((f) => open.some((s) => s.id === f));
  return { spaces, fallback: (waiting ? null : initial) ?? fav ?? open[0]?.id ?? null };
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

/** Pick any open space: yours first and marked, then the rest (you join one when you post or open a room there). */
export function SpaceChoice({ value, onChange, label = 'In which space' }: Props) {
  const favourites = useSpaces((s) => s.favourites);
  const previewJoin = useCreate((s) => s.previewJoin);
  const { data: mine = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [other, setOther] = useState<Space | null>(null);
  const { data: found = [] } = useQuery({
    queryKey: qk.findSpaces(q),
    queryFn: () => api.findSpaces(q),
    enabled: open,
    placeholderData: (was) => was,
  });
  const t = q.trim().toLowerCase();
  const isMine = (id: string) => mine.some((m) => m.id === id);
  const yours = [...mine]
    .filter(ready)
    .filter((s) => !t || `${s.title} ${s.about}`.toLowerCase().includes(t))
    .sort((a, b) => Number(!favourites.includes(a.id)) - Number(!favourites.includes(b.id)));
  const others = found.filter((s) => ready(s) && !s.private && !isMine(s.id));
  const picked = mine.find((s) => s.id === value) ?? (other?.id === value ? other : undefined);
  const pick = (s: Space) => {
    setOpen(false);
    setQ('');
    setOther(isMine(s.id) ? null : s);
    // a space with house rules is shown first; you join it there, then carry on
    if (!isMine(s.id) && s.rules?.length) previewJoin(s, () => onChange(s.id));
    else onChange(s.id);
  };

  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="nm-muted mb-1.5 p-0 text-[13px] font-bold">{label}</legend>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label}: ${picked ? short(picked) : 'choose a space'}`}
        onClick={() => setOpen(!open)}
        className="nm-field !flex items-center justify-between gap-3 text-left font-bold"
      >
        <span className="min-w-0 truncate">{picked ? short(picked) : 'Choose a space'}</span>
        <span aria-hidden="true" className={open ? 'rotate-180' : ''}>
          ▾
        </span>
      </button>
      {picked && !isMine(picked.id) && !open ? (
        <p className="nm-muted mb-0 mt-1.5 text-[13px]">You’ll join {short(picked)} when you do this.</p>
      ) : null}
      {open ? (
        <div className="mt-2 rounded-[20px] border-[1.5px] border-ink bg-paper p-1.5">
          {t || yours.length + others.length >= SEARCH_FROM ? (
            <input
              className="nm-field mb-1"
              type="search"
              aria-label="Find a space"
              placeholder="Find a space"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              // Enter would send the post
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
            />
          ) : null}
          <ul className="nm-scroll m-0 max-h-60 list-none overflow-y-auto p-0">
            {[...yours, ...others].map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={value === s.id}
                  onClick={() => pick(s)}
                  className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left text-ink ${value === s.id ? 'bg-butter' : 'bg-transparent'}`}
                >
                  <SpaceBadge space={s} size={32} />
                  <span className="min-w-0 flex-1 truncate font-bold">{short(s)}</span>
                  {isMine(s.id) ? (
                    <span className="flex flex-none items-center gap-1 rounded-full bg-mint px-2.5 py-1 text-[13px] font-bold">
                      <svg
                        aria-hidden="true"
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                      <span className="max-[359px]:sr-only">You’re in</span>
                    </span>
                  ) : (
                    <span className="nm-muted flex-none text-[13px] font-semibold">You’ll join</span>
                  )}
                </button>
              </li>
            ))}
            {t && !yours.length && !others.length ? (
              <li className="nm-muted px-2 py-2 text-sm">Nothing by that name.</li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </fieldset>
  );
}
