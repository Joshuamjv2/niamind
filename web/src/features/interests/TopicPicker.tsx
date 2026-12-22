import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Topic } from '@/data/api';
import { Chip } from '@/ui';

const GROUPS: { kind: NonNullable<Topic['kind']>; label: string }[] = [
  { kind: 'enjoy', label: 'Things you enjoy' },
  { kind: 'life', label: 'What’s going on' },
];

type Props = {
  picked: string[];
  onPicked: (ids: string[]) => void;
  /** words of your own, for things the list doesn't have yet */
  own: string[];
  onOwn: (words: string[]) => void;
  /** how many topics can be picked (none: any number) */
  max?: number;
  ownMax?: number;
  /** show the two groups with their names (people), or one list (spaces) */
  grouped?: boolean;
  label: string;
};

/** Topic chips from the team's list, and "+ Add your own" for anything that isn't there yet. */
export function TopicPicker({ picked, onPicked, own, onOwn, max, ownMax = 5, grouped = true, label }: Props) {
  const { data: topics = [] } = useQuery({ queryKey: ['topics'], queryFn: api.topics, staleTime: 3_600_000 });
  const [adding, setAdding] = useState(false);
  const [words, setWords] = useState('');
  const full = max !== undefined && picked.length >= max;
  const toggle = (id: string) =>
    onPicked(picked.includes(id) ? picked.filter((x) => x !== id) : full ? picked : [...picked, id]);
  const add = () => {
    const w = words.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (w.length >= 2 && !own.some((o) => o.toLowerCase() === w.toLowerCase())) onOwn([...own, w]);
    setWords('');
    setAdding(false);
  };
  const chips = (list: Topic[]) => (
    <div className="flex flex-wrap gap-2">
      {list.map((t) => (
        <Chip
          key={t.id}
          pressed={picked.includes(t.id)}
          disabled={!picked.includes(t.id) && full}
          className="min-h-10 disabled:opacity-40"
          onClick={() => toggle(t.id)}
        >
          {t.name}
        </Chip>
      ))}
    </div>
  );
  return (
    <div role="group" aria-label={label}>
      {grouped
        ? GROUPS.map((g) => {
            const list = topics.filter((t) => (t.kind ?? 'enjoy') === g.kind);
            return list.length ? (
              <div key={g.kind} className="mb-4">
                <p className="m-0 mb-2 text-[12px] font-extrabold uppercase tracking-[0.07em] text-muted">{g.label}</p>
                {chips(list)}
              </div>
            ) : null;
          })
        : chips(topics)}
      <div className={`flex flex-wrap items-center gap-2 ${grouped ? '' : 'mt-3'}`}>
        {own.map((w) => (
          <Chip
            key={w}
            pressed
            aria-label={`${w}, your own. Tap to take it off`}
            onClick={() => onOwn(own.filter((x) => x !== w))}
          >
            {w} <span aria-hidden="true">×</span>
          </Chip>
        ))}
        {adding ? (
          // not a form of its own: this also sits inside the form for starting a space
          <div
            className="flex items-center gap-2"
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              add();
            }}
          >
            <input
              autoFocus
              className="nm-field !min-h-10 w-44 !rounded-full !py-1.5"
              aria-label="Your own"
              placeholder="Chess, night shifts…"
              maxLength={40}
              value={words}
              onChange={(e) => setWords(e.target.value)}
              onBlur={add}
            />
          </div>
        ) : own.length < ownMax ? (
          <Chip className="border-dashed" onClick={() => setAdding(true)}>
            + Add your own
          </Chip>
        ) : null}
      </div>
    </div>
  );
}
