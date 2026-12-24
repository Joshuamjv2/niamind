import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { Avatar, Button, useToast } from '@/ui';
import { spaceError } from './messages';

/** For a private space's starter and keepers: who is asking to join. Shows nothing otherwise. */
export function WantsIn({ space }: { space: Space }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({
    queryKey: qk.space(space.id),
    queryFn: () => api.space(space.id),
    enabled: !!(space.canEdit ?? space.mine),
  });
  const list = data?.wantsIn ?? [];
  if (!list.length) return null;
  const answer = async (people: string[], yes: boolean) => {
    setBusy(true);
    try {
      await api.answerAsks(space.id, people, yes);
      await qc.invalidateQueries({ queryKey: qk.space(space.id) });
      const one = people.length === 1 ? list.find((w) => w.person.id === people[0])?.person.name : null;
      say(!yes ? 'Done.' : one ? `${one} is in.` : 'They’re all in.');
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Asking to join" className="mt-4 rounded-2xl border-[1.5px] border-ink bg-butter px-3.5 py-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="m-0 text-[15px] font-bold">Asking to join</h2>
        {list.length > 1 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void answer(
                list.map((w) => w.person.id),
                true,
              )
            }
            className="min-h-11 bg-transparent font-bold text-link"
          >
            Let everyone in
          </button>
        ) : null}
      </div>
      <ul className="m-0 max-h-[300px] list-none overflow-y-auto p-0">
        {list.map(({ person: p, words }) => (
          <li
            key={p.id}
            aria-label={p.name}
            className="flex items-center gap-2.5 border-t border-dashed border-ink/30 py-2"
          >
            <Avatar a={p.avatar} size={34} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="m-0 truncate text-[15px] font-bold">{p.name}</p>
              {words ? <p className="m-0 mt-0.5 text-[14px] text-muted [overflow-wrap:anywhere]">{words}</p> : null}
            </div>
            <Button className="!px-3.5 text-[14px]" disabled={busy} onClick={() => void answer([p.id], true)}>
              Let in
            </Button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void answer([p.id], false)}
              className="min-h-11 flex-none bg-transparent px-1 text-[14px] font-bold text-ink underline"
            >
              Not now
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
