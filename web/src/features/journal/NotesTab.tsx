import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '@/ui';
import { quickRepo, type QuickNote } from '@/data/device/db';
import { RemoveButton } from './RemoveButton';

const STICKY = ['#F5C242', '#CBEAE4', '#FBD8C4', '#E4DDF5'];

/** Quick notes: small sticky scraps. */
export function NotesTab() {
  const [draft, setDraft] = useState('');
  const notes = useLiveQuery(() => quickRepo.list(), [], [] as QuickNote[]);
  const add = async () => {
    if (!draft.trim()) return;
    await quickRepo.add(draft);
    setDraft('');
  };
  return (
    <div>
      <form
        className="flex gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input className="nm-field min-w-0 flex-1" aria-label="Quick note" placeholder="A quick note" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" className="px-5">Add</Button>
      </form>
      {draft.trim() ? <p className="nm-muted m-0 mt-2 text-[13px]">Draft kept here until you add it.</p> : null}
      {notes.length === 0 ? <p className="m-0 mt-5 text-muted">No notes yet. Small things go here.</p> : null}
      <div className="mt-5 grid grid-cols-2 gap-3.5">
        {notes.map((n, i) => (
          <div key={n.id} className="relative min-h-[110px] rounded-xl border-[1.5px] border-ink px-3.5 pb-3.5 pt-4 shadow-[2px_2px_0_var(--color-shadow)]" style={{ background: STICKY[i % STICKY.length], color: '#1B2240' }}>
            <p className="m-0 pr-6 text-base font-semibold leading-snug [overflow-wrap:anywhere]">{n.text}</p>
            <RemoveButton label="Remove note" onClick={() => quickRepo.remove(n.id)} className="absolute right-0.5 top-0.5 !text-[#1B2240]" />
          </div>
        ))}
      </div>
    </div>
  );
}
