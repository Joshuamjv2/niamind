import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/data/api';
import { Avatar, useToast } from '@/ui';

/** Settings: the people you blocked, with Unblock. Only shows once you've blocked someone. */
export function BlockedCard() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: people = [] } = useQuery({ queryKey: ['blocked'], queryFn: api.blocked });
  if (!people.length) return null;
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
    <section className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper p-4">
      <h2 className="m-0 font-display text-[20px] font-bold tracking-tight">Blocked people</h2>
      <ul className="m-0 mt-1 list-none p-0">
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
