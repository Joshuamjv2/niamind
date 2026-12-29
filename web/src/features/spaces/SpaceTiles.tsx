import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { useSpaces } from './store';
import { toOpen } from './ToOpen';
import { spaceStatus } from './status';
import { textOn } from '@/ui/contrast';

const STATUS = { live: 'A room is on now', new: 'New posts', 'caught-up': 'All caught up' } as const;
const tile =
  'nm-press block min-h-[108px] rounded-[18px] border-[1.5px] border-ink p-3 text-left text-ink shadow-[2px_2px_0_var(--color-shadow)]';
const glyph =
  'grid size-[34px] place-items-center rounded-[11px] border-[1.5px] border-ink bg-paper font-display text-[17px] font-bold';

/**
 * Your spaces on Home as tiles. A few spaces fill a tidy grid; many collapse to three plus "All".
 * With one or two, a "Find a space" tile keeps the row from looking empty.
 */
export function SpaceTiles() {
  const { favourites, seen, muted, openPicker } = useSpaces();
  const { data: spaces = [], isPending } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const status = (s: Space) => spaceStatus(s, seen, muted);
  const ranked = [...spaces].sort(
    (a, b) =>
      Number(favourites.includes(b.id)) - Number(favourites.includes(a.id)) ||
      Number(status(a) === 'caught-up') - Number(status(b) === 'caught-up'),
  );
  const shown = spaces.length > 4 ? ranked.slice(0, 3) : ranked;

  // While loading, hold the space quietly instead of flashing "Find a space" at someone who has spaces.
  if (isPending)
    return (
      <div className="mt-1 grid grid-cols-2 gap-2.5" aria-busy="true" aria-label="Loading your spaces">
        {[0, 1].map((k) => (
          <span key={k} className="block min-h-[108px] rounded-[18px] border-[1.5px] border-ink/15 bg-paper" />
        ))}
      </div>
    );

  return (
    <div className="mt-1 grid grid-cols-2 gap-2.5">
      {shown.map((s) => {
        const st = status(s);
        const on = textOn(s.colour);
        return (
          <Link
            key={s.id}
            to="/out-there"
            search={{ space: s.id }}
            className={tile}
            style={{ background: s.colour, color: on.ink }}
          >
            <span className="flex items-center justify-between gap-2">
              <span
                aria-hidden="true"
                className={glyph}
                style={{ borderColor: '#1B2240', background: '#FFFDF8', color: '#1B2240' }}
              >
                {s.initial}
              </span>
              {st !== 'caught-up' ? (
                <span
                  aria-hidden="true"
                  className={'size-2.5 rounded-full border-2 bg-rust'}
                  style={{ borderColor: on.ink }}
                />
              ) : null}
            </span>
            <span className="mt-2.5 line-clamp-2 block text-base font-bold leading-tight">{s.title.split(',')[0]}</span>
            <span className="mt-0.5 block text-[13px] font-semibold" style={{ color: on.muted }}>
              {toOpen(s) || (muted.includes(s.id) ? 'Muted' : STATUS[st])}
            </span>
          </Link>
        );
      })}
      {spaces.length > shown.length ? (
        <button type="button" onClick={openPicker} className={tile + ' border-dashed bg-paper'}>
          <span aria-hidden="true" className={glyph}>
            +
          </span>
          <span className="mt-2.5 block text-base font-bold leading-tight">All {spaces.length} spaces</span>
          <span className="mt-0.5 block text-[13px] font-semibold text-muted">Favourites, search and mute</span>
        </button>
      ) : spaces.length <= 2 ? (
        <Link to="/spaces" className={tile + ' border-dashed bg-paper'}>
          <span aria-hidden="true" className={glyph}>
            +
          </span>
          <span className="mt-2.5 block text-base font-bold leading-tight">Find a space</span>
          <span className="mt-0.5 block text-[13px] font-semibold text-muted">Small, slow communities</span>
        </Link>
      ) : null}
    </div>
  );
}
