import { useQuery } from '@tanstack/react-query';
import { api } from '@/data/api';

/** What a space is about, as small outlined chips (names from the team's list). */
export function TopicChips({ ids, className = '' }: { ids?: string[]; className?: string }) {
  const { data: topics = [] } = useQuery({
    queryKey: ['topics'],
    queryFn: api.topics,
    staleTime: 3_600_000,
    enabled: !!ids?.length,
  });
  const names = (ids ?? []).map((id) => topics.find((t) => t.id === id)?.name).filter((n): n is string => !!n);
  if (!names.length) return null;
  return (
    <ul aria-label="About" className={`m-0 flex list-none flex-wrap gap-1.5 p-0 ${className}`}>
      {names.map((n) => (
        <li
          key={n}
          className="rounded-full border-[1.5px] border-ink bg-paper px-2.5 py-0.5 text-[12px] font-bold text-ink"
        >
          {n}
        </li>
      ))}
    </ul>
  );
}
