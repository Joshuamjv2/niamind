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
import { TeamLimits } from './TeamLimits';
import { Button, Chip, DidNotLoad, EmptyPage, Sheet, Switch, useToast, Waiting } from '@/ui';

/** New spaces and new names, waiting for a yes or a no, the longest wait first. And whether they wait at all. */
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
      say(now.on ? 'New spaces and names wait for a yes from the team.' : 'New spaces and names go up straight away.');
    },
    onError: (e) => say(describeError(e)),
  });
  const waiting = (spaces.data ?? [])
    .filter((s) => s.status === 'waiting')
    .sort((a, b) => (a.askedAt ?? '').localeCompare(b.askedAt ?? ''));
  const names = (spaces.data ?? [])
    .filter((s) => s.newTitle)
    .sort((a, b) => (a.renamedAt ?? '').localeCompare(b.renamedAt ?? ''));
  return (
    <div>
      <div className="rounded-[20px] border-[1.5px] border-ink bg-paper px-3 py-1.5">
        <Switch
          label="Approve new spaces and names first"
          on={approving.data?.on ?? true}
          disabled={!approving.data || set.isPending}
          onChange={(on) => set.mutate(on)}
        />
      </div>
      <TeamLimits spaces />
      {spaces.isPending ? <Waiting as="cards" n={2} className="mt-5" /> : null}
      {spaces.isError ? <DidNotLoad error={spaces.error} again={spaces.refetch} className="mt-5" /> : null}
      {spaces.isSuccess && !waiting.length && !names.length ? <EmptyPage art="quiet" line="Nothing waiting" /> : null}
      {names.length ? (
        <section aria-label="New names" className="mt-6">
          <h2 className="nm-heading mb-2.5 mt-0">New names</h2>
          <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
            {names.map((s) => (
              <NewName key={s.id + s.newTitle} s={s} name={s.newTitle!} />
            ))}
          </ul>
        </section>
      ) : null}
      {names.length && waiting.length ? <h2 className="nm-heading mb-0 mt-6">New spaces</h2> : null}
      <ul className="m-0 mt-4 flex list-none flex-col gap-3.5 p-0">
        {waiting.map((s) => (
          <Asked key={s.id} s={s} />
        ))}
      </ul>
    </div>
  );
}

function NewName({ s, name }: { s: AdminSpace; name: string }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const answer = useMutation({
    mutationFn: (yes: boolean) => adminApi.answerName(s.id, name, yes),
    onSuccess: (_, yes) => {
      say(yes ? `It’s now ${name}.` : `It stays ${s.title}.`);
      void qc.invalidateQueries({ queryKey: ['spaces'] });
    },
    onError: (e) => say(spaceError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  return (
    <li className="rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 text-sm text-muted">
        <b className="text-ink">{s.renamedBy?.name ?? 'Someone'}</b> {s.renamedBy?.handle}
        {s.renamedAt ? ` · ${ago(s.renamedAt)}` : ''}
      </p>
      <div className="mt-2.5 flex items-center gap-3">
        <SpaceBadge space={s} size={44} />
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <p className="m-0 text-[15px] text-muted line-through">{s.title}</p>
          <h3 className="m-0 text-[17px] font-bold leading-tight">{name}</h3>
        </div>
      </div>
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <Button disabled={answer.isPending} onClick={() => answer.mutate(true)}>
          Approve
        </Button>
        <Button variant="secondary" disabled={answer.isPending} onClick={() => answer.mutate(false)}>
          Say no
        </Button>
      </div>
    </li>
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
      <SpacePhotos
        photos={[
          ...(s.cover ? [s.cover] : []),
          ...(s.picture && s.picture.id !== s.cover?.id ? [s.picture] : []),
          ...(s.photos ?? []),
        ]}
        title={s.title}
        className="mt-3"
      />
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
