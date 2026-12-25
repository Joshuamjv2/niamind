import { useQuery } from '@tanstack/react-query';
import { api, qk, STAMPS_PER_WEEK } from '@/data/api';

/** One small stamp: perforated edge, a heart in the middle. */
function MiniStamp() {
  const W = 22;
  const H = 28;
  const holes: [number, number][] = [];
  for (let x = 2; x < W; x += 4) holes.push([x, 0], [x, H]);
  for (let y = 2; y < H; y += 4) holes.push([0, y], [W, y]);
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="block">
      <rect width={W} height={H} rx="1" fill="#F5C242" />
      {holes.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.1" fill="var(--color-paper)" />
      ))}
      <rect x="3" y="3" width={W - 6} height={H - 6} fill="#FFF1C7" stroke="#1B2240" strokeWidth=".8" />
      <path
        d="M11 19c-3.6-2.4-5.4-4-5.4-6.2a2.7 2.7 0 0 1 5.4-.8 2.7 2.7 0 0 1 5.4.8c0 2.2-1.8 3.8-5.4 6.2z"
        fill="#C2410C"
      />
    </svg>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en', { weekday: 'long' });

/** Your stamps this week: full ones you still have, empty boxes for the ones you used. */
export function StampRow({ caption = true }: { caption?: boolean }) {
  const { data } = useQuery({ queryKey: qk.stamps, queryFn: api.stamps });
  const per = data?.perWeek ?? STAMPS_PER_WEEK;
  const left = data?.left ?? 0; // until we know: empty boxes, never a wrong number
  return (
    <div>
      <div
        role="img"
        aria-label={data ? `${left} of ${per} stamps left this week` : 'Your stamps'}
        className="flex flex-wrap gap-1.5"
      >
        {Array.from({ length: per }, (_, i) =>
          i < left ? (
            <MiniStamp key={i} />
          ) : (
            <span
              key={i}
              aria-hidden="true"
              className="block h-7 w-[22px] rounded-[2px] border-[1.5px] border-dashed border-ink/35"
            />
          ),
        )}
      </div>
      {caption ? (
        <p className="mb-0 mt-1.5 text-sm text-muted">
          {data
            ? `${left === 0 ? 'No stamps left this week.' : `${left} of ${per} stamps left this week.`} New ones ${day(data.resetsAt)}.`
            : '\u00a0'}
        </p>
      ) : null}
    </div>
  );
}
