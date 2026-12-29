import { useQuery } from '@tanstack/react-query';
import { api, type Space } from '@/data/api';
import { Lock, Waiting } from '@/ui';
import { textOn } from '@/ui/contrast';
import { useCreate } from '@/features/create/createStore';
import { SpaceBadge } from './SpaceBadge';
import { toOpen } from './ToOpen';
import { TopicChips } from './TopicChips';

/** Below this many spaces, Out there suggests a few more right at the top. */
export const SUGGEST_UNDER = 5;

/** Whether there are any is known: until then the posts below wait, so they don't show and then jump. */
export function useSpacesForYou(wanted = true) {
  const q = useQuery({ queryKey: ['spaces', 'for-you'], queryFn: api.spacesForYou, enabled: wanted });
  return { spaces: q.data ?? [], coming: wanted && q.isPending && q.failureCount === 0 };
}

/**
 * A few spaces you're not in yet, the ones about your interests first, then the liveliest. They slide sideways;
 * the next one peeks in so it's clear there's more. Join opens the short sheet (house rules folded) and lands you in it.
 */
export function SpacesForYou({ className = '' }: { className?: string }) {
  const previewJoin = useCreate((x) => x.previewJoin);
  const { spaces, coming } = useSpacesForYou();
  if (coming)
    return (
      // the height they'll take, so the posts below don't jump
      <Waiting as="tiles" className={className} />
    );
  if (!spaces.length) return null;
  return (
    <section aria-labelledby="for-you" className={className}>
      <h2 id="for-you" className="nm-heading m-0">
        Spaces for you
      </h2>
      <ul className="nm-scroll -mx-4 m-0 mt-2 flex list-none gap-2.5 overflow-x-auto px-4 pb-2 pt-0.5">
        {spaces.map((s) => (
          <ForYou key={s.id} s={s} onJoin={() => previewJoin(s)} />
        ))}
      </ul>
    </section>
  );
}

function ForYou({ s, onJoin }: { s: Space; onJoin: () => void }) {
  const on = textOn(s.colour);
  return (
    <li
      className="flex w-[226px] flex-none flex-col rounded-[18px] border-[1.5px] border-ink p-3 shadow-[2px_2px_0_var(--color-shadow)]"
      style={{ background: s.colour, color: on.ink }}
    >
      <div className="flex items-center gap-2.5">
        <SpaceBadge space={{ ...s, colour: '#FFFDF8' }} size={48} />
        <h3 className="m-0 line-clamp-2 min-w-0 text-[16px] font-bold leading-tight [overflow-wrap:anywhere]">
          {s.title} {s.private ? <Lock size={13} /> : null}
        </h3>
      </div>
      <p className="m-0 mt-2 line-clamp-2 text-[13px] leading-snug" style={{ color: on.muted }}>
        {s.about}
      </p>
      {toOpen(s) ? <p className="m-0 mt-2 text-[13px] font-bold">{toOpen(s)}</p> : null}
      <TopicChips ids={s.topics?.slice(0, 2)} className="mt-2" />
      <div className="mt-auto pt-3">
        <button
          type="button"
          onClick={onJoin}
          aria-label={`${s.private ? 'Ask to join' : 'Join'} ${s.title}`}
          className="nm-press min-h-10 rounded-full border-[1.5px] border-ink bg-teal px-4 text-[14px] font-bold text-white"
        >
          {s.asked === 'waiting' ? 'Asked' : s.private ? 'Ask to join' : 'Join'}
        </button>
      </div>
    </li>
  );
}
