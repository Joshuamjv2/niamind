import { PinIcon } from '@/app/shell/icons';
import { useState } from 'react';
import { Button, QuickMenu } from '@/ui';
import { isToday, quickRepo, type QuickNote, useLiveQuery } from '@/data/journal/book';
import { useRoomUi } from '@/features/rooms/roomStore';
import { useJournal } from '@/data/journal/keeper';
import { half } from '@/data/device/half';
import { useHalf } from '@/data/device/useHalf';
import { useAuth } from '@/features/auth/store';

const STICKY = ['#F5C242', '#CBEAE4', '#FBD8C4', '#E4DDF5'];
/** each note keeps its colour, wherever pinning moves it */
export const colorOf = (id: string) =>
  STICKY[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % STICKY.length]!;

/** Quick notes: small sticky scraps. */
export function NotesTab() {
  const locks = useJournal((s) => s.lock); // behind a lock, nothing is left lying in the browser
  const [draft, setDraft] = useState(() => half.get<string>(useAuth.getState().user?.id, 'note') ?? '');
  useHalf('note', draft, !draft.trim(), locks);
  const compose = useRoomUi((s) => s.compose);
  const notes = useLiveQuery(() => quickRepo.list(), [], [] as QuickNote[]);
  // only today's notes can be changed; earlier days are kept as written
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [menu, setMenu] = useState<QuickNote | null>(null);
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
        <input
          className="nm-field min-w-0 flex-1"
          aria-label="Quick note"
          placeholder="A quick note"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button type="submit" className="px-5">
          Add
        </Button>
      </form>
      {draft.trim() ? <p className="nm-muted m-0 mt-2 text-[13px]">Draft kept here until you add it.</p> : null}
      <div className="mt-5 grid grid-cols-2 gap-3.5">
        {notes.map((n) => (
          <div
            key={n.id}
            className="relative min-h-[110px] rounded-xl border-[1.5px] border-ink px-3.5 pb-3.5 pt-4 shadow-[2px_2px_0_var(--color-shadow)]"
            style={{ background: colorOf(n.id), color: '#1B2240' }}
          >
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
                  <button
                    type="submit"
                    disabled={!editing.text.trim()}
                    className="min-h-9 bg-transparent p-0 text-[13px] font-bold underline disabled:opacity-50"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="min-h-9 bg-transparent p-0 text-[13px] font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`Note: ${n.text.slice(0, 60)}`}
                onClick={() => setMenu(n)}
                className="block min-h-[78px] w-full bg-transparent p-0 pr-7 text-left text-base font-semibold leading-snug text-inherit [overflow-wrap:anywhere]"
              >
                {n.text}
              </button>
            )}
            {editing?.id === n.id ? null : (
              <button
                type="button"
                aria-pressed={!!n.pinned}
                aria-label={`${n.pinned ? 'Unpin' : 'Pin'} the note “${n.text.slice(0, 40)}”`}
                onClick={() => void quickRepo.pin(n.id, !n.pinned)}
                className="absolute right-0 top-0 grid size-11 place-items-center bg-transparent p-0"
              >
                <span
                  className={[
                    'grid size-7 place-items-center rounded-full',
                    n.pinned ? 'border-[1.5px] border-[#1B2240] bg-white text-rust-deep' : 'text-[#1B2240]/45',
                  ].join(' ')}
                >
                  <PinIcon size={14} />
                </span>
              </button>
            )}
          </div>
        ))}
      </div>
      <QuickMenu
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu ? menu.text.slice(0, 60) : ''}
        actions={
          menu
            ? [
                ...(isToday(menu.date)
                  ? [{ label: 'Edit', onSelect: () => setEditing({ id: menu.id, text: menu.text }) }]
                  : []),
                {
                  label: 'Post it',
                  onSelect: () =>
                    compose(null, {
                      text: menu.text,
                      look: { font: 'plain', size: 'small', align: 'left', bg: colorOf(menu.id) },
                    }),
                },
                { label: 'Delete', danger: true, onSelect: () => void quickRepo.remove(menu.id) },
              ]
            : []
        }
      />
    </div>
  );
}
