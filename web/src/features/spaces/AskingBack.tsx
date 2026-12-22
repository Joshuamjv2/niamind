import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import type { AskingBack as Ask, Space } from '@/data/api/types';
import { Avatar, Button, Sheet, useToast } from '@/ui';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** For a space's starter and keepers: people they removed who asked to come back. Shows nothing otherwise. */
export function AskingBack({ space }: { space: Space }) {
  const { data } = useQuery({
    queryKey: qk.space(space.id),
    queryFn: () => api.space(space.id),
    enabled: !!(space.canEdit ?? space.mine),
  });
  const list = data?.asking ?? [];
  if (!list.length) return null;
  return (
    <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
      {list.map((a) => (
        <Card key={a.person.id} a={a} space={space} />
      ))}
    </ul>
  );
}

function Card({ a, space }: { a: Ask; space: Space }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const answer = async (yes: boolean) => {
    setBusy(true);
    try {
      await api.answerAsking(space.id, a.person.id, yes);
      await qc.invalidateQueries({ queryKey: qk.space(space.id) });
      say(yes ? `${a.person.name} can join again.` : 'Done.');
    } catch {
      say('That did not work. Try again.');
      setBusy(false);
    }
  };
  return (
    <li className="flex gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3.5">
      <Avatar a={a.person.avatar} size={40} />
      <div className="min-w-0 flex-1">
        <p className="m-0 font-extrabold">{a.person.name} asked to come back</p>
        {a.words ? (
          <p className="m-0 mt-1.5 font-hand text-[19px] leading-tight [overflow-wrap:anywhere]">“{a.words}”</p>
        ) : null}
        <p className="m-0 mt-2 text-[14px] text-muted [overflow-wrap:anywhere]">
          Removed {day(a.removedAt)}
          {a.reason ? ` · “${a.reason}”` : ''}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void answer(true)}>
            Let back in
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => setSure(true)}>
            No
          </Button>
        </div>
        <Sheet open={sure} onClose={() => setSure(false)} title={`Say no to ${a.person.name}?`}>
          <div className="flex gap-2.5">
            <Button variant="secondary" className="flex-1" onClick={() => setSure(false)}>
              Back
            </Button>
            <Button className="flex-1 !bg-rust-deep !text-paper" disabled={busy} onClick={() => void answer(false)}>
              Say no
            </Button>
          </div>
        </Sheet>
      </div>
    </li>
  );
}
