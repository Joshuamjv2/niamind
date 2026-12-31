import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/data/api';
import { Avatar, useToast } from '@/ui';

export const useBlocked = () => useQuery({ queryKey: ['blocked'], queryFn: api.blocked });

/** Settings: the people you blocked, with Unblock. */
export function BlockedCard() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: people = [] } = useBlocked();
  if (!people.length) return <p className="m-0 mt-3 text-muted">Nobody is blocked.</p>;
  const unblock = async (id: string, name: string) => {
    try {
      await api.unblockPerson(id);
      await qc.invalidateQueries();
      say(`${name} is unblocked.`);
    } catch {
      say('That did not work. Try again.');
    }
  };
  return (
    <section className="mt-3 rounded-[22px] border-[1.5px] border-ink bg-paper px-4 py-1">
      <ul className="m-0 list-none p-0">
        {people.map((p) => (
          <li
            key={p.id}
            className="flex min-h-14 items-center gap-3 border-b border-dashed border-line last:border-b-0"
          >
            <Avatar a={p.avatar} label={p.name} size={34} />
            <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
            <button
              type="button"
              onClick={() => void unblock(p.id, p.name)}
              className="min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink"
            >
              Unblock
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
