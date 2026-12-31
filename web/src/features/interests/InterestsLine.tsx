import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/data/api';
import { Button, Sheet, useToast } from '@/ui';
import { SheetLine } from '@/features/settings/Line';
import { TopicPicker } from './TopicPicker';

/** Settings: what you're interested in. Only you see it; it only decides which spaces are suggested. */
export function InterestsLine() {
  const { data } = useQuery({ queryKey: ['interests'], queryFn: api.interests });
  const { data: topics = [] } = useQuery({ queryKey: ['topics'], queryFn: api.topics, staleTime: 3_600_000 });
  const [open, setOpen] = useState(false);
  const names = [
    ...(data?.topics ?? []).map((id) => topics.find((t) => t.id === id)?.name ?? id),
    ...(data?.own ?? []),
  ];
  return (
    <>
      <SheetLine
        label="Your interests"
        value={data ? names.join(', ') || 'Pick some' : ''}
        onOpen={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title="Your interests" size="tall">
        <p className="m-0 mb-3 text-[14px] text-muted">Only you see these.</p>
        {open && data ? <Edit start={data} done={() => setOpen(false)} /> : null}
      </Sheet>
    </>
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
