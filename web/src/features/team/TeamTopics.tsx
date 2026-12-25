import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type AdminTopic, type TopicSuggestion } from '@/data/api/admin';
import { DidNotLoad, useToast, Waiting } from '@/ui';

const pill =
  'min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink disabled:opacity-50';
const KINDS = { enjoy: 'Things people enjoy', life: 'What’s going on' } as const;

/** The topics everyone picks from, and the words people wrote themselves, waiting to be sorted. */
export function TeamTopics() {
  const list = useQuery({ queryKey: ['admin', 'topics'], queryFn: adminApi.topics });
  const topics = list.data ?? [];
  const { data: waiting = [] } = useQuery({ queryKey: ['admin', 'topic-suggestions'], queryFn: adminApi.suggestions });
  if (list.isPending) return <Waiting as="rows" />;
  if (list.isError) return <DidNotLoad error={list.error} again={list.refetch} className="" />;
  return (
    <section aria-label="Topics">
      {waiting.length ? (
        <>
          <h3 className="m-0 mt-1 text-[15px] font-bold">Suggested by people · {waiting.length}</h3>
          <ul className="m-0 mt-2 flex list-none flex-col gap-2.5 p-0">
            {waiting.map((w) => (
              <Suggestion key={w.key} w={w} topics={topics.filter((t) => !t.hidden)} />
            ))}
          </ul>
        </>
      ) : null}
      <h3 className="m-0 mt-5 text-[15px] font-bold">The list</h3>
      {(['enjoy', 'life'] as const).map((k) => (
        <div key={k} className="mt-2">
          <p className="m-0 mb-1 text-[12px] font-extrabold uppercase tracking-[0.07em] text-muted">{KINDS[k]}</p>
          <ul className="m-0 list-none rounded-[20px] border-[1.5px] border-ink bg-paper px-3.5 py-1 p-0">
            {topics
              .filter((t) => t.kind === k)
              .map((t) => (
                <TopicRow key={t.id} t={t} />
              ))}
          </ul>
        </div>
      ))}
      <AddTopic />
    </section>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['admin', 'topics'] }),
      qc.invalidateQueries({ queryKey: ['admin', 'topic-suggestions'] }),
      qc.invalidateQueries({ queryKey: ['topics'] }),
    ]);
}

function Suggestion({ w, topics }: { w: TopicSuggestion; topics: AdminTopic[] }) {
  const refresh = useRefresh();
  const say = useToast((s) => s.say);
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      say(done);
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const who = [
    w.people ? `${w.people} ${w.people === 1 ? 'person' : 'people'}` : '',
    w.spaces ? `${w.spaces} ${w.spaces === 1 ? 'space' : 'spaces'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 font-bold">
        {w.words} <span className="text-[13px] font-semibold text-muted">· {who}</span>
      </p>
      {w.spellings.length > 1 ? (
        <p className="m-0 mt-0.5 text-[13px] text-muted">Also written: {w.spellings.join(', ')}</p>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <select
          aria-label={`Put “${w.words}” into a topic`}
          className="nm-field !min-h-10 !w-auto !rounded-full !py-1.5"
          value={into}
          onChange={(e) => setInto(e.target.value)}
        >
          <option value="">Put into a topic…</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={pill}
          disabled={!into || busy}
          onClick={() =>
            void act(
              () => adminApi.mergeSuggestion(w.spellings, into),
              `Added to ${topics.find((t) => t.id === into)?.name}.`,
            )
          }
        >
          Merge
        </button>
        <button
          type="button"
          className={pill}
          disabled={busy}
          onClick={() =>
            void act(() => adminApi.addSuggestion(w.spellings, w.words, 'enjoy'), `${w.words} is a topic now.`)
          }
        >
          Add as new
        </button>
        <button
          type="button"
          className={pill}
          disabled={busy}
          onClick={() => void act(() => adminApi.dismissSuggestion(w.spellings), 'Dismissed.')}
        >
          Dismiss
        </button>
      </div>
    </li>
  );
}

function TopicRow({ t }: { t: AdminTopic }) {
  const refresh = useRefresh();
  const say = useToast((s) => s.say);
  const [name, setName] = useState<string | null>(null);
  const save = async (e: Parameters<typeof adminApi.editTopic>[1], done: string) => {
    try {
      await adminApi.editTopic(t.id, e);
      await refresh();
      setName(null);
      say(done);
    } catch {
      say('That did not work. Try again.');
    }
  };
  return (
    <li
      className={[
        'flex min-h-12 flex-wrap items-center gap-2 border-b border-dashed border-line py-1 last:border-b-0',
        t.hidden ? 'text-muted' : '',
      ].join(' ')}
    >
      {name !== null ? (
        <form
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2) void save({ name: name.trim() }, 'Renamed.');
          }}
        >
          <input
            autoFocus
            className="nm-field !min-h-10 flex-1 !py-1.5"
            aria-label={`New name for ${t.name}`}
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className={pill}>
            Save
          </button>
        </form>
      ) : (
        <>
          <span className="flex min-w-0 flex-1 basis-full items-baseline gap-2 pt-1.5 sm:basis-0 sm:pt-0">
            <span className="min-w-0 flex-1 font-semibold">{t.name}</span>
            <span className="flex-none text-[13px] text-muted">
              {t.hidden ? 'hidden' : `${t.spaces} ${t.spaces === 1 ? 'space' : 'spaces'}`}
            </span>
          </span>
          <button type="button" className={pill} onClick={() => setName(t.name)}>
            Rename
          </button>
          <button
            type="button"
            className={pill}
            onClick={() => void save({ hidden: !t.hidden }, t.hidden ? 'Shown again.' : 'Hidden.')}
          >
            {t.hidden ? 'Show' : 'Hide'}
          </button>
          <button
            type="button"
            className={pill}
            aria-label={`Move ${t.name} to ${t.kind === 'enjoy' ? 'what’s going on' : 'things people enjoy'}`}
            onClick={() => void save({ kind: t.kind === 'enjoy' ? 'life' : 'enjoy' }, 'Moved.')}
          >
            Move
          </button>
        </>
      )}
    </li>
  );
}

function AddTopic() {
  const refresh = useRefresh();
  const say = useToast((s) => s.say);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'enjoy' | 'life'>('enjoy');
  const add = async () => {
    try {
      await adminApi.addTopic(name.trim(), kind);
      setName('');
      await refresh();
      say('Added.');
    } catch {
      say('There may already be a topic like that.');
    }
  };
  return (
    <form
      className="mt-4 flex flex-wrap gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim().length >= 2) void add();
      }}
    >
      <input
        className="nm-field !min-h-11 min-w-0 flex-1 basis-full sm:basis-0"
        aria-label="New topic"
        placeholder="New topic"
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
      />
      <select
        aria-label="Its group"
        className="nm-field !min-h-11 !w-auto"
        value={kind}
        onChange={(e) => setKind(e.target.value as 'enjoy' | 'life')}
      >
        <option value="enjoy">{KINDS.enjoy}</option>
        <option value="life">{KINDS.life}</option>
      </select>
      <button type="submit" className={pill + ' !bg-teal !text-paper'} disabled={name.trim().length < 2}>
        Add
      </button>
    </form>
  );
}
