import { useDeferredValue, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Person } from '@/data/api';
import { adminApi } from '@/data/api/admin';
import { Avatar } from '@/ui';

/** For the team: anyone on Niamind. */
export const findAnyone = async (q: string) => (await adminApi.people({ q })).map((p) => p.person);

/** Type a name or a handle and the people it could be come up under it; picking one puts their handle in. */
export function PersonField({
  label,
  value,
  onChange,
  onPick,
  find,
  from = 'anyone',
  not = [],
  none,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onPick?: (p: Person) => void;
  find: (q: string) => Promise<Person[]>;
  /** where `find` looks, to keep what it found apart from other places */
  from?: string;
  /** handles to leave out: they're in already */
  not?: string[] | undefined;
  none: string;
}) {
  const id = useId();
  const [picked, setPicked] = useState('');
  const [at, setAt] = useState(-1);
  const q = useDeferredValue(value.trim().replace(/^@/, ''));
  const open = !!q && value !== picked;
  const found = useQuery({
    queryKey: ['person-field', from, q],
    queryFn: () => find(q),
    enabled: open,
    placeholderData: (was) => was,
    staleTime: 30_000,
  });
  const people = open ? (found.data ?? []).filter((p) => !not.includes(p.handle)).slice(0, 6) : [];
  // at the end of a sheet, with the phone's keyboard up, they'd come up out of sight
  const list = useRef<HTMLDivElement>(null);
  const many = people.length;
  useEffect(() => {
    if (many) list.current?.scrollIntoView?.({ block: 'nearest' });
  }, [many]);
  const pick = (p: Person) => {
    setPicked(p.handle);
    setAt(-1);
    onChange(p.handle);
    onPick?.(p);
  };
  const keys = (e: KeyboardEvent) => {
    if (!people.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + people.length) % people.length);
    } else if (e.key === 'Enter' && people[at]) {
      e.preventDefault();
      pick(people[at]);
    }
  };
  return (
    <div className="min-w-0 flex-1">
      <input
        className="nm-field !min-h-11 w-full !py-2"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={people.length > 0}
        aria-controls={id}
        aria-activedescendant={people[at] ? `${id}-${at}` : undefined}
        placeholder="Name or @handle"
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={40}
        value={value}
        onChange={(e) => {
          setAt(-1);
          onChange(e.target.value);
        }}
        onKeyDown={keys}
      />
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label="People"
        hidden={!people.length}
        className="m-0 mt-1.5 scroll-mb-4 rounded-2xl border-[1.5px] border-ink bg-paper p-1"
      >
        {people.map((p, i) => (
          <div
            key={p.id}
            id={`${id}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === at}
            // before the box loses its focus, so the phone's keyboard stays where it is
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(p)}
            className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1 ${i === at ? 'bg-mint' : ''}`}
          >
            <Avatar a={p.avatar} size={34} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate font-bold">{p.name}</span>
              <span className="block truncate text-[13px] text-muted">{p.handle}</span>
            </span>
          </div>
        ))}
      </div>
      {open && found.isSuccess && !found.isPlaceholderData && !people.length ? (
        <p role="status" className="m-0 mt-1.5 px-1 text-[14px] text-muted">
          {none}
        </p>
      ) : null}
    </div>
  );
}
