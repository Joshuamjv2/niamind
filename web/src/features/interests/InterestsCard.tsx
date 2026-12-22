import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/data/api';
import { Button, Sheet, useToast } from '@/ui';
import { TopicPicker } from './TopicPicker';

/** Settings: what you're interested in. Only you see it; it only decides which spaces are suggested. */
export function InterestsCard() {
  const { data } = useQuery({ queryKey: ['interests'], queryFn: api.interests });
  const { data: topics = [] } = useQuery({ queryKey: ['topics'], queryFn: api.topics, staleTime: 3_600_000 });
  const [open, setOpen] = useState(false);
  const names = [
    ...(data?.topics ?? []).map((id) => topics.find((t) => t.id === id)?.name ?? id),
    ...(data?.own ?? []),
  ];
  return (
    <section aria-labelledby="interests-title" className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper p-4">
      <h2 id="interests-title" className="m-0 font-display text-[20px] font-bold tracking-tight">
        Your interests
      </h2>
      <p className="m-0 mt-1 text-[14px] text-muted">Only you see these. They decide which spaces we suggest.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {names.map((n) => (
          <span
            key={n}
            className="inline-flex min-h-9 items-center rounded-full border-[1.5px] border-ink bg-mustard px-3.5 text-sm font-semibold"
          >
            {n}
          </span>
        ))}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-9 rounded-full border-[1.5px] border-dashed border-ink bg-paper px-3.5 text-sm font-semibold text-ink"
        >
          {names.length ? 'Change' : '+ Pick some'}
        </button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Your interests" size="tall">
        {open && data ? <Edit start={data} done={() => setOpen(false)} /> : null}
      </Sheet>
    </section>
  );
}

function Edit({ start, done }: { start: { topics: string[]; own: string[] }; done: () => void }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [picked, setPicked] = useState(start.topics);
  const [own, setOwn] = useState(start.own);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      qc.setQueryData(['interests'], await api.setInterests(picked, own));
      void qc.invalidateQueries({ queryKey: ['spaces'] });
      done();
      say('Saved.');
    } catch {
      say('Could not save just now. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <TopicPicker label="Your interests" picked={picked} onPicked={setPicked} own={own} onOwn={setOwn} />
      <Button className="mt-5 w-full" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}
