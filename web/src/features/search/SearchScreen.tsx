import { useDeferredValue, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { api, qk, type Space } from '@/data/api';
import { deviceDb } from '@/data/device/db';
import { clip, pageDate } from '@/features/journal/dates';
import { Avatar } from '@/ui';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';

const has = (text: string, q: string) => text.toLowerCase().includes(q);
const row = 'flex min-h-12 items-center gap-3 py-1.5 text-ink no-underline';
const spaceRow = (s: Space) => (
  <>
    <SpaceBadge space={s} size={36} />
    <span className="min-w-0">
      <span className="block font-bold">{s.title}</span>
      <span className="block truncate text-[13px] text-muted">{s.about}</span>
    </span>
  </>
);

/** One search box for everything: spaces, your circle, and your own journal (searched on this phone only). */
export function SearchScreen() {
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim().toLowerCase());
  const { data: spaces = [] } = useQuery({ queryKey: qk.findSpaces(q), queryFn: () => api.findSpaces(q), enabled: q.length > 0 });
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const mine = useLiveQuery(
    async () => {
      if (!q) return [];
      const [pages, notes, todos] = await Promise.all([deviceDb.journal.toArray(), deviceDb.quick.toArray(), deviceDb.todos.toArray()]);
      return [
        ...pages.filter((p) => has(p.text, q)).map((p) => ({ id: p.id, text: p.text, date: p.date, tab: 'notebook' as const, kind: 'Page' })),
        ...notes.filter((n) => has(n.text, q)).map((n) => ({ id: n.id, text: n.text, date: n.date, tab: 'notes' as const, kind: 'Note' })),
        ...todos.filter((t) => has(t.text, q)).map((t) => ({ id: t.id, text: t.text, date: t.date, tab: 'todo' as const, kind: 'To-do' })),
      ].sort((a, b) => b.date - a.date).slice(0, 8);
    },
    [q],
    [],
  );
  const people = q ? (circle?.friends ?? []).filter((p) => has(p.name, q) || has(p.handle, q)) : [];
  const nothing = q && !spaces.length && !people.length && !mine.length;

  return (
    <div className="pb-6">
      <h1 className="sr-only">Search</h1>
      <input
        className="nm-field mt-1"
        type="search"
        autoFocus
        aria-label="Search spaces, your circle and your journal"
        placeholder="Spaces, people, your notes"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {nothing ? <p className="nm-muted mt-4">Nothing found for “{text.trim()}”.</p> : null}
      {people.length ? (
        <section aria-label="People" className="mt-4">
          <h2 className="nm-heading">People</h2>
          <ul className="m-0 list-none p-0">
            {people.map((p) => (
              <li key={p.id}>
                <Link to="/people/$id" params={{ id: p.id }} className="flex min-h-12 items-center gap-3 py-1.5 text-ink no-underline">
                  <Avatar a={p.avatar} size={36} />
                  <span className="font-bold">{p.name}</span>
                  <span className="text-sm text-muted">{p.handle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {q && spaces.length ? (
        <section aria-label="Spaces" className="mt-4">
          <h2 className="nm-heading">Spaces</h2>
          <ul className="m-0 list-none p-0">
            {spaces.slice(0, 8).map((s) => (
              <li key={s.id}>
                {s.joined ? (
                  <Link to="/out-there" search={{ space: s.id }} className={row}>{spaceRow(s)}</Link>
                ) : (
                  <Link to="/space/$slug" params={{ slug: s.id }} className={row}>{spaceRow(s)}</Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {mine.length ? (
        <section aria-label="Your journal" className="mt-4">
          <h2 className="nm-heading">Your journal</h2>
          <ul className="m-0 list-none p-0">
            {mine.map((m) => (
              <li key={m.id}>
                <Link to="/journal" search={{ tab: m.tab }} className="block py-2 text-ink no-underline">
                  <span className="block text-[13px] font-bold text-muted">{m.kind} · {pageDate(m.date)}</span>
                  <span className="block truncate">{clip(m.text, 100)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
