import { PinIcon } from '@/app/shell/icons';
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '@/ui';
import { isToday, quickRepo, type QuickNote } from '@/data/device/db';
import { RemoveButton } from './RemoveButton';
import { useRoomUi } from '@/features/rooms/roomStore';

const STICKY = ['#F5C242', '#CBEAE4', '#FBD8C4', '#E4DDF5'];
/** each note keeps its colour, wherever pinning moves it */
export const colorOf = (id: string) => STICKY[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % STICKY.length]!;

/** Quick notes: small sticky scraps. */
export function NotesTab() {
  const [draft, setDraft] = useState('');
  const compose = useRoomUi((s) => s.compose);
  const notes = useLiveQuery(() => quickRepo.list(), [], [] as QuickNote[]);
  // only today's notes can be changed; earlier days are kept as written
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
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
        {notes.map((n) => (
          <div key={n.id} className="relative min-h-[110px] rounded-xl border-[1.5px] border-ink px-3.5 pb-3.5 pt-4 shadow-[2px_2px_0_var(--color-shadow)]" style={{ background: colorOf(n.id), color: '#1B2240' }}>
            {editing?.id === n.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void quickRepo.edit(n.id, editing.text).then(() => setEditing(null));
                }}
              >
                <textarea
                  autoFocus
                  aria-label="Change this note"
                  rows={3}
                  value={editing.text}
                  onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                  className="block w-full resize-none rounded-md border-[1.5px] border-[#1B2240] bg-white/50 p-1.5 pr-6 text-base font-semibold leading-snug text-[#1B2240]"
                />
                <div className="mt-1 flex gap-3">
                  <button type="submit" disabled={!editing.text.trim()} className="min-h-9 bg-transparent p-0 text-[13px] font-bold underline disabled:opacity-50">Keep</button>
                  <button type="button" onClick={() => setEditing(null)} className="min-h-9 bg-transparent p-0 text-[13px] font-semibold">Cancel</button>
                </div>
              </form>
            ) : (
              <>
                {n.pinned ? (
                  <p className="m-0 mb-1 flex items-center gap-1 text-[12px] font-extrabold text-rust-deep">
                    <PinIcon size={12} />
                    Pinned
                  </p>
                ) : null}
                <p className="m-0 pr-6 text-base font-semibold leading-snug [overflow-wrap:anywhere]">{n.text}</p>
              </>
            )}
            {editing?.id === n.id ? null : (
              <div className="mt-2 flex gap-3">
                {isToday(n.date) ? (
                  <button type="button" onClick={() => setEditing({ id: n.id, text: n.text })} aria-label={`Edit the note “${n.text.slice(0, 40)}”`} className="min-h-9 bg-transparent p-0 text-[13px] font-bold underline">
                    Edit
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => compose(null, { text: n.text, look: { font: 'plain', size: 'small', align: 'left', bg: colorOf(n.id)! } })}
                  aria-label={`Post the note “${n.text.slice(0, 40)}” to a space`}
                  className="min-h-9 bg-transparent p-0 text-[13px] font-bold underline"
                >
                  Post it
                </button>
                <button
                  type="button"
                  onClick={() => void quickRepo.pin(n.id, !n.pinned)}
                  aria-label={`${n.pinned ? 'Unpin' : 'Pin'} the note “${n.text.slice(0, 40)}”`}
                  className="min-h-9 bg-transparent p-0 text-[13px] font-bold underline"
                >
                  {n.pinned ? 'Unpin' : 'Pin'}
                </button>
              </div>
            )}
            <RemoveButton label="Remove note" onClick={() => quickRepo.remove(n.id)} className="absolute right-0.5 top-0.5 !text-[#1B2240]" />
          </div>
        ))}
      </div>
    </div>
  );
}
