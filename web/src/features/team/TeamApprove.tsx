import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type AdminSpace } from '@/data/api/admin';
import type { NoReason } from '@/data/api';
import { ago } from '@/data/api/http';
import { describeError } from '@/features/auth/messages';
import { useCreate } from '@/features/create/createStore';
import { NO_LINES, spaceError } from '@/features/spaces/messages';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { HouseRules } from '@/features/spaces/HouseRules';
import { SpacePhotos } from '@/features/spaces/SpacePhotos';
import { TopicChips } from '@/features/spaces/TopicChips';
import { Button, Chip, Sheet, Switch, useToast } from '@/ui';

/** New spaces, waiting for a yes or a no, the longest wait first. And whether they wait at all. */
export function TeamApprove() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const spaces = useQuery({ queryKey: ['admin', 'spaces'], queryFn: adminApi.spaces });
  const approving = useQuery({ queryKey: ['admin', 'approving'], queryFn: adminApi.approving });
  const set = useMutation({
    mutationFn: adminApi.setApproving,
    onSuccess: (now) => {
      qc.setQueryData(['admin', 'approving'], now);
      void qc.invalidateQueries({ queryKey: ['admin', 'log'] });
      say(now.on ? 'New spaces wait for a yes from the team.' : 'New spaces open straight away.');
    },
    onError: (e) => say(describeError(e)),
  });
  const waiting = (spaces.data ?? [])
    .filter((s) => s.status === 'waiting')
    .sort((a, b) => (a.askedAt ?? '').localeCompare(b.askedAt ?? ''));
  return (
    <div>
      <div className="rounded-[20px] border-[1.5px] border-ink bg-paper px-3 py-1.5">
        <Switch
          label="Approve new spaces first"
          on={approving.data?.on ?? true}
          disabled={!approving.data || set.isPending}
          onChange={(on) => set.mutate(on)}
        />
      </div>
      {spaces.isPending ? <p className="mt-5 text-muted">One moment…</p> : null}
      {spaces.isError ? (
        <p role="alert" className="mt-5 font-bold text-rust-deep">
          {describeError(spaces.error)}
        </p>
      ) : null}
      {spaces.isSuccess && !waiting.length ? <p className="mt-5 text-muted">Nothing waiting.</p> : null}
      <ul className="m-0 mt-4 flex list-none flex-col gap-3.5 p-0">
        {waiting.map((s) => (
          <Asked key={s.id} s={s} />
        ))}
      </ul>
    </div>
  );
}

function Asked({ s }: { s: AdminSpace }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const editSpace = useCreate((x) => x.editSpace);
  const [saying, setSaying] = useState(false);
  const answered = (done: string) => {
    say(done);
    void qc.invalidateQueries({ queryKey: ['spaces'] });
    return qc.invalidateQueries({ queryKey: ['admin'] });
  };
  const yes = useMutation({
    mutationFn: () => adminApi.approve(s.id),
    onSuccess: () => answered(`${s.title} is open.`),
    onError: (e) => {
      say(spaceError(e));
      void qc.invalidateQueries({ queryKey: ['admin'] }); // somebody else may have answered first
    },
  });
  return (
    <li className="rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 text-sm text-muted">
        {s.startedBy ? (
          <>
            Started by <b className="text-ink">{s.startedBy.name}</b> {s.startedBy.handle}
          </>
        ) : (
          'Started by Niamind'
        )}
        {s.askedAt ? ` · ${ago(s.askedAt)}` : ''}
      </p>
      <div className="mt-2.5 flex items-start gap-3">
        <SpaceBadge space={s} size={44} />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[17px] font-bold leading-tight">{s.title}</h2>
          <p className="m-0 mt-1 whitespace-pre-line text-[15px] leading-snug text-muted [overflow-wrap:anywhere]">
            {s.about}
          </p>
          <TopicChips ids={s.topics} className="mt-2" />
          {s.ownTopics?.length ? (
            <p className="m-0 mt-1.5 text-sm font-bold text-rust-deep">{s.ownTopics.join(', ')}</p>
          ) : null}
        </div>
      </div>
      <SpacePhotos photos={[...(s.cover ? [s.cover] : []), ...(s.photos ?? [])]} title={s.title} className="mt-3" />
      {s.rules?.length ? (
        <details className="mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-bold underline">
            {s.rules.length} house {s.rules.length === 1 ? 'rule' : 'rules'}
          </summary>
          <HouseRules rules={s.rules} />
        </details>
      ) : null}
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <Button disabled={yes.isPending} onClick={() => yes.mutate()}>
          Approve
        </Button>
        <Button variant="secondary" disabled={yes.isPending} onClick={() => setSaying(true)}>
          Say no
        </Button>
        <Button variant="secondary" disabled={yes.isPending} onClick={() => editSpace(s)}>
          Edit
        </Button>
      </div>
      <Sheet open={saying} onClose={() => setSaying(false)} title={`Say no to ${s.title}?`}>
        <SayNo
          s={s}
          done={() => {
            setSaying(false);
            void answered(s.startedBy ? `${s.startedBy.name} will see why.` : 'Done.');
          }}
        />
      </Sheet>
    </li>
  );
}

function SayNo({ s, done }: { s: AdminSpace; done: () => void }) {
  const [reason, setReason] = useState<NoReason | null>(null);
  const [words, setWords] = useState('');
  const no = useMutation({ mutationFn: () => adminApi.sayNo(s.id, reason!, words.trim()), onSuccess: done });
  return (
    <div className="pt-1">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Why">
        {(Object.keys(NO_LINES) as NoReason[]).map((r) => (
          <Chip key={r} pressed={reason === r} className="min-h-11" onClick={() => setReason(r)}>
            {NO_LINES[r]}
          </Chip>
        ))}
      </div>
      <textarea
        className="nm-field mt-4 w-full"
        rows={3}
        maxLength={400}
        aria-label="Add a few words"
        placeholder="Add a few words (optional)"
        value={words}
        onChange={(e) => setWords(e.target.value)}
      />
      {no.isError ? (
        <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
          {spaceError(no.error)}
        </p>
      ) : null}
      <Button className="mt-4 w-full" disabled={!reason || no.isPending} onClick={() => no.mutate()}>
        Say no
      </Button>
    </div>
  );
}
