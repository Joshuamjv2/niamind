import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { SpaceTile } from '@/ui';
import { CheckIcon } from '@/app/shell/icons';
import { useSpaces } from './store';
import { spaceStatus, storySpaces, type SpaceStatus } from './status';

const RING: Record<SpaceStatus, string> = { live: 'var(--color-rust)', new: 'var(--color-mustard)', 'caught-up': 'transparent' };
const CAPTION: Record<SpaceStatus, string> = { live: 'Live now', new: 'New', 'caught-up': '' };
const SPOKEN: Record<SpaceStatus, string> = { live: 'a room is live', new: 'new posts', 'caught-up': 'nothing new' };

function Ring({ status, check, children }: { status: SpaceStatus; check: boolean; children: React.ReactNode }) {
  return (
    <span className="relative grid place-items-center rounded-full p-[3px]" style={{ background: RING[status] }}>
      <span className="rounded-full bg-cream p-[3px]">{children}</span>
      {check && status === 'caught-up' ? (
        <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 grid size-[22px] place-items-center rounded-full border-2 border-ink bg-teal text-white">
          <CheckIcon />
        </span>
      ) : null}
    </span>
  );
}

function Story({ label, caption, status, check = false, selected, onClick, spoken, children }: { label: string; caption?: string; check?: boolean; status: SpaceStatus; selected: boolean; onClick: () => void; spoken: string; children: React.ReactNode }) {
  return (
    <li className="flex-none">
      <button type="button" onClick={onClick} aria-label={`${label}, ${spoken}`} aria-current={selected ? 'true' : undefined} className="flex w-[84px] flex-col items-center gap-1 md:w-[72px] bg-transparent p-0 text-center">
        <Ring status={status} check={check}>{children}</Ring>
        <span className={['block w-full truncate text-xs', selected ? 'font-extrabold underline decoration-2 underline-offset-4' : 'font-semibold'].join(' ')}>{label}</span>
        <span aria-hidden="true" className={['block h-3.5 text-[11px] font-extrabold leading-[14px]', status === 'live' ? 'text-rust' : 'text-muted'].join(' ')}>{caption}</span>
      </button>
    </li>
  );
}

/**
 * Your spaces as a row of stories. On a phone it swipes sideways; on a wider screen it fits in one row, or wraps onto a second. A rust ring: a room is live. A mustard ring: posts you have not seen.
 * A green check: nothing to see. Never a count. Opening a space clears its "new".
 */
export function SpaceStories({ selected, showAll = false, className }: { selected?: string; showAll?: boolean; className?: string }) {
  const navigate = useNavigate();
  const { favourites, seen, muted, openPicker } = useSpaces();
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const items = storySpaces(spaces, favourites, seen, muted, selected);
  const go = (space?: string) => navigate({ to: '/out-there', search: space ? { space } : {} });

  return (
    <nav aria-label="Your spaces" className={className}>
      <ul className="nm-scroll m-0 flex list-none gap-3 overflow-x-auto p-0 pb-1 pt-3 md:flex-wrap md:gap-x-1.5 md:gap-y-2 md:overflow-visible">
        {showAll ? (
          <Story label="All" status="caught-up" spoken="every space" selected={!selected} onClick={() => go()}>
            <SpaceTile initial="All" colour="var(--color-mustard)" size={60} round />
          </Story>
        ) : null}
        {items.map((s: Space) => {
          const status = spaceStatus(s, seen, muted);
          return (
            <Story key={s.id} check label={s.title.split(',')[0]} caption={CAPTION[status]} status={status} spoken={SPOKEN[status]} selected={selected === s.id} onClick={() => go(s.id)}>
              <SpaceTile initial={s.initial} colour={s.colour} size={60} round />
            </Story>
          );
        })}
        <Story label="More" status="caught-up" spoken="choose a space" selected={false} onClick={openPicker}>
          <SpaceTile initial="…" colour="var(--color-paper)" size={60} round />
        </Story>
      </ul>
    </nav>
  );
}
