import { useState } from 'react';
import { Button } from '@/ui';
import { todoRepo, type Reminder, type Todo, useLiveQuery } from '@/data/journal/book';
import { BellIcon, CheckIcon } from '@/app/shell/icons';
import { remText } from './dates';
import { ReminderSheet } from './ReminderSheet';
import { RemoveButton } from './RemoveButton';
import { askToNotify } from './notify';

type Sheet = { id: string | 'new'; title: string; rem: Reminder } | null;

/** To-dos. They stay on the list, ticked and struck through, until you remove them. Each can carry a reminder. */
export function TodoTab() {
  const [draft, setDraft] = useState('');
  const [remNew, setRemNew] = useState<Reminder>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const todos = useLiveQuery(() => todoRepo.list(), [], [] as Todo[]);

  const add = async () => {
    if (!draft.trim()) return;
    await todoRepo.add(draft, remNew);
    setDraft('');
    setRemNew(null);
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
          aria-label="New to-do"
          placeholder="Something to do"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button type="submit" className="px-5">
          Add
        </Button>
      </form>
      <button
        type="button"
        onClick={() => setSheet({ id: 'new', title: 'New to-do', rem: remNew })}
        aria-label="Set a reminder for this to-do"
        className="mt-1.5 flex min-h-11 items-center gap-2 bg-transparent p-0 text-[15px] font-bold text-ink"
      >
        <span style={{ opacity: remNew ? 1 : 0.45 }}>
          <BellIcon filled={!!remNew} />
        </span>
        <span>{remNew ? remText(remNew) : 'No reminder'}</span>
        <span className="nm-muted" aria-hidden="true">
          ›
        </span>
      </button>

      <div className="mt-2.5">
        {todos.map((t) => (
          <div key={t.id} className="nm-line flex items-center gap-1.5 py-0.5">
            <button
              type="button"
              aria-label={(t.done ? 'Mark not done: ' : 'Mark done: ') + t.text}
              aria-pressed={t.done}
              onClick={() => todoRepo.toggle(t.id)}
              className="grid size-11 flex-none place-items-center bg-transparent"
            >
              <span
                className="grid size-[26px] place-items-center rounded-lg border-[1.5px] border-ink"
                style={{ background: t.done ? 'var(--color-mint)' : 'var(--color-paper)' }}
              >
                <span style={{ opacity: t.done ? 1 : 0 }}>
                  <CheckIcon />
                </span>
              </span>
            </button>
            <span className="min-w-0 flex-1 py-1">
              <span
                className="block text-[17px] leading-tight [overflow-wrap:anywhere]"
                style={{ textDecoration: t.done ? 'line-through' : 'none', opacity: t.done ? 0.55 : 1 }}
              >
                {t.text}
              </span>
              {t.rem ? <span className="nm-muted mt-px block text-[13px] font-semibold">{remText(t.rem)}</span> : null}
            </span>
            <button
              type="button"
              aria-label={t.rem ? `Reminder: ${remText(t.rem)}. Tap to change.` : 'Add a reminder'}
              onClick={() => setSheet({ id: t.id, title: t.text, rem: t.rem })}
              className="grid size-11 flex-none place-items-center bg-transparent"
              style={{ opacity: t.rem ? 1 : 0.45 }}
            >
              <BellIcon filled={!!t.rem} />
            </button>
            <RemoveButton label={`Remove: ${t.text}`} onClick={() => todoRepo.remove(t.id)} />
          </div>
        ))}
      </div>

      <ReminderSheet
        open={!!sheet}
        subject={sheet?.title ?? ''}
        value={sheet?.rem ?? null}
        onClose={() => setSheet(null)}
        onSave={async (rem) => {
          if (sheet?.id === 'new') setRemNew(rem);
          else if (sheet) await todoRepo.setReminder(sheet.id, rem);
          if (rem) void askToNotify();
          setSheet(null);
        }}
      />
    </div>
  );
}
