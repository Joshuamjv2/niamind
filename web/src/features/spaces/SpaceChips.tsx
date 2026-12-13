import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Chip } from '@/ui';
import { ChevronDown } from '@/app/shell/icons';
import { useSpaces } from './store';
import { spaceStatus } from './status';

/** The feed's filter, as in the design: All, your favourites (a dot when something is new or live), and Spaces ▾. */
export function SpaceChips({ selected }: { selected?: string }) {
  const navigate = useNavigate();
  const { favourites, seen, muted, openPicker } = useSpaces();
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const chips = spaces.filter((s) => favourites.includes(s.id) || s.id === selected);
  const anyNew = spaces.some((s) => spaceStatus(s, seen, muted) !== 'caught-up');
  const dot = <span aria-hidden="true" className="ml-1.5 inline-block size-2.5 rounded-full bg-rust align-middle" />;

  return (
    <nav aria-label="Spaces" className="nm-scroll -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 pt-2 md:mx-0 md:min-h-12 md:flex-wrap md:content-center md:items-center md:px-0">
      <Chip pressed={!selected} className="min-h-11 text-[15px]" onClick={() => navigate({ to: '/out-there', search: {} })}>
        All{selected && anyNew ? dot : null}
      </Chip>
      {chips.map((s) => {
        const st = spaceStatus(s, seen, muted);
        return (
          <Chip key={s.id} pressed={selected === s.id} className="min-h-11 text-[15px]" onClick={() => navigate({ to: '/out-there', search: { space: s.id } })} aria-label={`${s.title}${st === 'caught-up' ? '' : st === 'live' ? ', a room is on' : ', new posts'}`}>
            {s.title.split(',')[0]}
            {st !== 'caught-up' && selected !== s.id ? dot : null}
          </Chip>
        );
      })}
      <Chip className="min-h-11 text-[15px]" onClick={openPicker}>
        <span className="inline-flex items-center gap-1">Spaces <ChevronDown /></span>
      </Chip>
      <Link to="/spaces" className="inline-flex min-h-11 flex-none items-center rounded-full border-2 border-dashed border-ink bg-transparent px-3.5 text-[15px] font-semibold text-ink">Find a space</Link>
    </nav>
  );
}
