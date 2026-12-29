import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { Sheet } from '@/ui';
import { SpaceBadge } from './SpaceBadge';
import { CheckIcon, SearchIcon, StarIcon } from '@/app/shell/icons';
import { useSpaces } from './store';

type Row = { head: string } | { space: Space };

/** One tall sheet to choose a space: search, Favourites (max 4), Live now, All A to Z. No member counts. */
export function SpacePicker({ current }: { current?: string } = {}) {
  const { pickerOpen, closePicker, favourites, toggleFavourite } = useSpaces();
  const navigate = useNavigate();
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const [q, setQ] = useState('');

  const rows = useMemo<Row[]>(() => {
    const match = (s: Space) => s.title.toLowerCase().includes(q.trim().toLowerCase());
    const list = spaces.filter(match);
    const favs = list.filter((s) => favourites.includes(s.id));
    const live = list.filter((s) => s.live && !favourites.includes(s.id));
    const all = [...list].sort((a, b) => a.title.localeCompare(b.title));
    const out: Row[] = [];
    if (favs.length) out.push({ head: 'Favourites' }, ...favs.map((space) => ({ space })));
    if (live.length) out.push({ head: 'Live now' }, ...live.map((space) => ({ space })));
    if (all.length) out.push({ head: 'All spaces' }, ...all.map((space) => ({ space })));
    return out;
  }, [spaces, favourites, q]);

  return (
    <Sheet open={pickerOpen} onClose={closePicker} title="Choose a space" size="tall">
      <label className="relative mb-3 block">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
          <SearchIcon />
        </span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search your spaces"
          placeholder="Search your spaces"
          className="min-h-11 w-full rounded-full border-[1.5px] border-ink bg-paper pl-10 pr-4 text-base"
        />
      </label>
      <ul className="m-0 list-none p-0">
        {rows.map((r, i) =>
          'head' in r ? (
            <li key={'h' + r.head + i} className="px-1 pb-1 pt-4 text-xs font-bold uppercase tracking-wider text-muted">
              {r.head}
            </li>
          ) : (
            <li key={r.space.id + i} className="flex items-center gap-1 border-b border-ink/10">
              <button
                type="button"
                onClick={() => {
                  closePicker();
                  navigate({ to: '/out-there', search: { space: r.space.id } });
                }}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 bg-transparent py-2 text-left"
              >
                <SpaceBadge space={r.space} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{r.space.title}</span>
                  <span className="block truncate text-sm text-muted">
                    {r.space.live ? '● ' : ''}
                    {r.space.activity}
                  </span>
                </span>
                {current === r.space.id ? <CheckIcon /> : null}
              </button>
              <button
                type="button"
                aria-label={
                  favourites.includes(r.space.id)
                    ? `Remove ${r.space.title} from favourites`
                    : `Add ${r.space.title} to favourites`
                }
                aria-pressed={favourites.includes(r.space.id)}
                onClick={() => toggleFavourite(r.space.id)}
                className="grid size-11 flex-none place-items-center rounded-full bg-transparent"
              >
                <StarIcon filled={favourites.includes(r.space.id)} />
              </button>
            </li>
          ),
        )}
      </ul>
      {rows.length === 0 ? <p className="text-muted">No space matches that. Try another word.</p> : null}
    </Sheet>
  );
}
