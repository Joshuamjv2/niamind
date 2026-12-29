import { useDeferredValue, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { albumApi, albumKey } from '@/data/api/album';
import { book, useLiveQuery } from '@/data/journal/book';
import { Emojied } from '@/features/emoji/Emojied';
import { clip, pageDate } from '@/features/journal/dates';
import { Avatar, Button, DidNotLoad, EmptyPage, PersonName, Waiting } from '@/ui';
import { useCreate } from '@/features/create/createStore';
import { toOpen } from '@/features/spaces/ToOpen';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { snippetOf } from '@/features/feed/snippet';
import { dayLabel } from '@/features/album/dates';

const has = (text: string | undefined, q: string) => !!text && text.toLowerCase().includes(q);
const row = 'flex min-h-12 items-center gap-3 py-1.5 text-ink no-underline';
const spaceRow = (s: Space) => (
  <>
    <SpaceBadge space={s} size={36} />
    <span className="min-w-0">
      <span className="block font-bold">{s.title}</span>
      <span className="block truncate text-[13px] text-muted">
        {toOpen(s) || (s.joined ? 'You’re in it' : s.about)}
      </span>
    </span>
  </>
);

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-4">
      <h2 className="nm-heading mb-1">{title.toLowerCase()}</h2>
      <ul className="m-0 list-none p-0">{children}</ul>
    </section>
  );
}

/**
 * One search box for everything you can reach: spaces (yours too), people in your circle and your spaces,
 * posts you can see, live rooms, your album's words, and your journal (unless it's locked).
 */
export function SearchScreen() {
  const [text, setText] = useState('');
  const startSpace = useCreate((s) => s.startSpace);
  const q = useDeferredValue(text.trim().toLowerCase());
  const on = q.length > 0;
  // while the next letter's answers are coming, the last ones stay
  const was = on ? keepPreviousData : undefined;
  const inSpaces = useQuery({
    queryKey: ['search', 'spaces', q],
    queryFn: () => api.searchSpaces(q),
    enabled: on,
    placeholderData: was,
  });
  const inPeople = useQuery({
    queryKey: ['search', 'people', q],
    queryFn: () => api.findPeople(q),
    enabled: on,
    placeholderData: was,
  });
  const inPosts = useQuery({
    queryKey: ['search', 'posts', q],
    queryFn: () => api.searchPosts(q),
    enabled: q.length > 1,
    placeholderData: was,
  });
  const spaces = (on && inSpaces.data) || [];
  const people = (on && inPeople.data) || [];
  const posts = (q.length > 1 && inPosts.data) || [];
  const looking = [inSpaces, inPeople, inPosts].some((x) => x.isFetching && (x.isPending || x.isPlaceholderData));
  const asked = [inSpaces, inPeople, inPosts];
  const failed = on ? asked.find((x) => x.error && !x.isPlaceholderData)?.error : null;
  const { data: rooms = [], isPending: roomsComing } = useQuery({ queryKey: qk.rooms, queryFn: api.rooms });
  // before you type: rooms on now, your spaces, and the friends you're most in touch with
  const { data: mySpaces = [], isPending: mineComing } = useQuery({
    queryKey: qk.spaces,
    queryFn: api.spaces,
    enabled: !on,
  });
  const { data: close = [] } = useQuery({ queryKey: ['search', 'close'], queryFn: api.closePeople, enabled: !on });
  const onNow = rooms.filter((r) => !r.startsAt && !r.closing).slice(0, 4);
  const { data: album } = useQuery({
    queryKey: albumKey('me'),
    queryFn: () => albumApi.get('me'),
    enabled: on,
    retry: false,
  });
  const liveRooms = on ? rooms.filter((r) => has(r.title, q) || has(r.topic, q)).slice(0, 5) : [];
  const photos = on ? (album?.photos ?? []).filter((p) => has(p.words, q)).slice(0, 6) : [];
  const mine = useLiveQuery(
    () => {
      if (!q) return [];
      const [pages, notes, todos] = [book.journal.toArray(), book.quick.toArray(), book.todos.toArray()];
      return [
        ...pages
          .filter((p) => has(p.text, q))
          .map((p) => ({ id: p.id, text: p.text, date: p.date, tab: 'notebook' as const, kind: 'Page' })),
        ...notes
          .filter((n) => has(n.text, q))
          .map((n) => ({ id: n.id, text: n.text, date: n.date, tab: 'notes' as const, kind: 'Note' })),
        ...todos
          .filter((t) => has(t.text, q))
          .map((t) => ({ id: t.id, text: t.text, date: t.date, tab: 'todo' as const, kind: 'To-do' })),
      ]
        .sort((a, b) => b.date - a.date)
        .slice(0, 8);
    },
    [q],
    [],
  );
  const nothing =
    on && !spaces.length && !people.length && !posts.length && !liveRooms.length && !photos.length && !mine.length;

  return (
    <div className="pb-6">
      <h1 className="sr-only">Search</h1>
      <input
        className="nm-field mt-1"
        type="search"
        autoFocus
        aria-label="Search spaces, people, posts, rooms and your journal"
        placeholder="Spaces, people, posts, your notes"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {(nothing && looking) || (!on && (roomsComing || mineComing)) ? <Waiting as="list" className="mt-4" /> : null}
      {nothing && !looking && failed ? (
        <DidNotLoad error={failed} again={() => Promise.all(asked.filter((x) => x.error).map((x) => x.refetch()))} />
      ) : null}
      {nothing && !looking && !failed ? (
        <EmptyPage art="search" line={`Nothing for “${text.trim()}”`}>
          <Button onClick={startSpace}>Start a space</Button>
        </EmptyPage>
      ) : null}
      {!on && !mineComing && onNow.length ? (
        <Group title="Live now">
          {onNow.map((r) => (
            <li key={r.id}>
              <Link to="/rooms/$id" params={{ id: r.id }} className={row}>
                <span
                  aria-hidden="true"
                  className="size-2.5 flex-none rounded-full border-[1.5px] border-ink bg-teal"
                />
                <span className="min-w-0">
                  <span className="block font-bold">{r.title}</span>
                  <span className="block truncate text-[13px] text-muted">{r.topic}</span>
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {!on && !roomsComing && mySpaces.length ? (
        <Group title="Your spaces">
          {mySpaces.slice(0, 6).map((s) => (
            <li key={s.id}>
              {s.status === 'open' ? (
                <Link to="/out-there" search={{ space: s.id }} className={row}>
                  {spaceRow(s)}
                </Link>
              ) : (
                <Link to="/space/$slug" params={{ slug: s.id }} className={row}>
                  {spaceRow(s)}
                </Link>
              )}
            </li>
          ))}
        </Group>
      ) : null}
      {!on && close.length ? (
        <Group title="Your people">
          {close.map((p) => (
            <li key={p.id}>
              <Link to="/people/$id" params={{ id: p.id }} className={row}>
                <Avatar a={p.avatar} size={36} />
                <span className="font-bold">
                  <PersonName p={p} />
                </span>
                <span className="text-sm text-muted">{p.handle}</span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {spaces.length ? (
        <Group title="Spaces">
          {spaces.slice(0, 8).map((s) => (
            <li key={s.id}>
              {s.joined && s.status === 'open' ? (
                <Link to="/out-there" search={{ space: s.id }} className={row}>
                  {spaceRow(s)}
                </Link>
              ) : (
                <Link to="/space/$slug" params={{ slug: s.id }} className={row}>
                  {spaceRow(s)}
                </Link>
              )}
            </li>
          ))}
        </Group>
      ) : null}
      {people.length ? (
        <Group title="People">
          {people.map((p) => (
            <li key={p.id}>
              <Link to="/people/$id" params={{ id: p.id }} className={row}>
                <Avatar a={p.avatar} size={36} />
                <span className="font-bold">
                  <PersonName p={p} />
                </span>
                <span className="text-sm text-muted">{p.handle}</span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {liveRooms.length ? (
        <Group title="Rooms">
          {liveRooms.map((r) => (
            <li key={r.id}>
              <Link to="/rooms/$id" params={{ id: r.id }} className={row}>
                <span
                  aria-hidden="true"
                  className="size-2.5 flex-none rounded-full border-[1.5px] border-ink bg-teal"
                />
                <span className="min-w-0">
                  <span className="block font-bold">{r.title}</span>
                  <span className="block truncate text-[13px] text-muted">{r.topic}</span>
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {posts.length ? (
        <Group title="Posts">
          {posts.slice(0, 8).map((p) => (
            <li key={p.id}>
              <Link to="/posts/$id" params={{ id: p.id }} className="block py-2 text-ink no-underline">
                <span className="block text-[13px] font-bold text-muted">
                  {p.mine ? 'You' : p.author.name} · {p.ago}
                </span>
                <span className="block truncate">{snippetOf(p, 100)}</span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {photos.length ? (
        <Group title="Your album">
          {photos.map((p) => (
            <li key={p.id}>
              <Link to="/journal" search={{ tab: 'album' }} className="block py-2 text-ink no-underline">
                <span className="block text-[13px] font-bold text-muted">Photo · {dayLabel(p.takenOn)}</span>
                <span className="block truncate">{p.words}</span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
      {mine.length ? (
        <Group title="Your journal">
          {mine.map((m) => (
            <li key={m.id}>
              <Link to="/journal" search={{ tab: m.tab }} className="block py-2 text-ink no-underline">
                <span className="block text-[13px] font-bold text-muted">
                  {m.kind} · {pageDate(m.date)}
                </span>
                <span className="block truncate">
                  <Emojied text={clip(m.text, 100)} still />
                </span>
              </Link>
            </li>
          ))}
        </Group>
      ) : null}
    </div>
  );
}
