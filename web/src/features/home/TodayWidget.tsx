import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { todoRepo, type Todo } from '@/data/device/db';
import { isoDay, remText } from '@/features/journal/dates';
import { CheckIcon } from '@/app/shell/icons';
import { Button } from '@/ui';

const MOST = 5;

/** What's due today (a reminder today, every day, or one that has passed) comes first; then the rest, oldest first. */
export function todayFirst(todos: Todo[], now = new Date()): Todo[] {
  const today = isoDay(0, now);
  const due = (t: Todo) => !!t.rem && (t.rem.kind === 'daily' || t.rem.date <= today);
  return todos.filter((t) => !t.done).sort((a, b) => Number(due(b)) - Number(due(a)) || a.date - b.date);
}

/** Your open to-dos and today's reminders. A few at most, so Home never turns into a long list. */
export function TodayWidget() {
  const todos = useLiveQuery(() => todoRepo.list(), [], [] as Todo[]);
  const [text, setText] = useState('');
  const open = todayFirst(todos);
  const shown = open.slice(0, MOST);
  const doneToday = todos.filter((t) => t.done).length;

  return (
    <section aria-labelledby="home-today" className="rounded-[22px] border-[1.5px] border-ink bg-peach p-3.5 shadow-[3px_3px_0_var(--color-shadow)]">
      <div className="flex items-baseline gap-2">
        <h2 id="home-today" className="m-0 flex-1 font-display text-[19px] font-bold tracking-tight">To do</h2>
        <span className="text-[13px] font-bold text-muted">{open.length ? `${open.length} open` : doneToday ? 'All done' : ''}</span>
      </div>
      {open.length === 0 ? <p className="nm-muted m-0 mt-1 text-[15px]">Nothing on your list. A fresh page.</p> : null}
      <ul className="m-0 mt-1 list-none p-0">
        {shown.map((t) => (
          <li key={t.id} className="flex items-center gap-1 border-b-[1.5px] border-dashed border-ink/20">
            <button type="button" aria-label={`Mark done: ${t.text}`} onClick={() => todoRepo.toggle(t.id)} className="-ml-2.5 grid h-12 w-11 flex-none place-items-center bg-transparent">
              <span className="grid size-6 place-items-center rounded-lg border-[1.5px] border-ink bg-paper">
                <span className="opacity-0"><CheckIcon /></span>
              </span>
            </button>
            <span className="min-w-0 flex-1 py-1">
              <span className="block text-[16px] font-bold leading-tight [overflow-wrap:anywhere]">{t.text}</span>
              {t.rem ? <span className="mt-px block text-[13px] font-semibold text-muted">{remText(t.rem)}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {open.length > MOST ? (
        <Link to="/journal" search={{ tab: 'todo' }} className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-link">
          {open.length - MOST} more in your journal
        </Link>
      ) : null}
      <form
        className="mt-2.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          void todoRepo.add(text);
          setText('');
        }}
      >
        <input className="nm-field min-w-0 flex-1 !bg-paper" aria-label="Add a to-do" placeholder="Add a to-do" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!text.trim()} className="px-5">Add</Button>
      </form>
    </section>
  );
}
