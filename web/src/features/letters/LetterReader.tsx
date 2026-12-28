import { useState } from 'react';
import { useAuth } from '@/features/auth/store';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Button, DidNotLoad, Waiting } from '@/ui';
import { SafetySheets } from '@/features/safety/SafetySheets';
import { useSafety } from '@/features/safety/safetyStore';
import { WaxSeal } from '@/paper';
import { TheLetter } from './TheLetter';
import { BackIcon } from '@/app/shell/icons';

/** Reading a letter. Unopened letters arrive sealed; breaking the seal is the only way in. */
export function LetterReader() {
  const me = useAuth((st) => st.user);
  const { id } = useParams({ from: '/letters/$id' });
  const qc = useQueryClient();
  const {
    data: letter,
    isPending,
    error,
    refetch,
  } = useQuery({ queryKey: qk.letter(id), queryFn: () => api.letter(id) });
  const [broken, setBroken] = useState(false);
  const safety = useSafety();
  const open = useMutation({
    mutationFn: () => api.markOpened(id),
    onSuccess: () => {
      setBroken(true);
      qc.invalidateQueries({ queryKey: qk.letters });
    },
  });

  const back = (
    <Link to="/circle" className="mt-3 inline-flex min-h-11 items-center gap-1 font-bold text-link">
      <BackIcon /> Circle
    </Link>
  );
  if (isPending)
    return (
      <main className="mx-auto max-w-[480px] px-4">
        {back}
        <Waiting as="page" className="mt-3" />
      </main>
    );
  if (!letter)
    return (
      <main className="mx-auto max-w-[480px] px-4">
        {back}
        {error ? <DidNotLoad error={error} again={refetch} /> : <p>This letter is not here any more.</p>}
      </main>
    );

  const from = letter.person;
  // the seal is the writer's, on the ones you sent too
  const initial = ((letter.dir === 'in' ? from.name : me?.display_name) ?? 'N').slice(0, 1);
  const sealed = letter.dir === 'in' && !letter.opened && !broken;

  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pb-16">
      {back}
      <h1 className="mb-4 mt-1 font-display text-2xl font-bold tracking-tight">
        {letter.dir === 'in' ? `A letter from ${from.name}` : `Your letter to ${from.name}`}
      </h1>

      {sealed ? (
        <div className="grid place-items-center gap-5 rounded-2xl border-[1.5px] border-ink bg-paper px-6 py-12 text-center shadow-[3px_3px_0_var(--color-shadow)]">
          <WaxSeal seed={letter.id} letter={initial} />
          <p className="m-0 font-hand text-[30px] font-semibold leading-tight">{from.name} sealed this for you.</p>
          <p className="m-0 text-muted">
            {letter.when}. Open it when you are ready. There is no rush and nobody sees when you read it.
          </p>
          <Button onClick={() => open.mutate()}>Break the seal</Button>
        </div>
      ) : (
        <TheLetter
          to={letter.dir === 'in' ? (me?.display_name?.split(' ')[0] ?? 'you') : from.name}
          from={initial}
          postmark={letter.postmark}
          seed={letter.id}
          l={letter}
        />
      )}

      {!sealed && letter.dir === 'in' ? (
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/letters/new"
            search={{ to: letter.personId }}
            className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-teal px-5 font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]"
          >
            Write back
          </Link>
        </div>
      ) : null}
      {!sealed && letter.dir === 'in' ? (
        <p className="mt-6 flex gap-5 text-sm font-bold">
          <button
            type="button"
            className="min-h-11 bg-transparent p-0 font-bold text-muted"
            onClick={() =>
              safety.openReport({ kind: 'letter', id: letter.id, about: { id: letter.personId, name: from.name } })
            }
          >
            Report
          </button>
          <button
            type="button"
            className="min-h-11 bg-transparent p-0 font-bold text-muted"
            onClick={() => safety.openBlock({ id: letter.personId, name: from.name })}
          >
            Block
          </button>
        </p>
      ) : null}
      <SafetySheets />
    </main>
  );
}
