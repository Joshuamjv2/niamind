import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { adminApi, type AccountInfo } from '@/data/api/admin';
import { spaceError } from '@/features/spaces/messages';
import { Button, TypeToConfirm, useToast } from '@/ui';

/** Find someone by handle and delete their account. */
export function TeamAccounts() {
  const [handle, setHandle] = useState('');
  const [found, setFound] = useState<AccountInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const find = async (e: FormEvent) => {
    e.preventDefault();
    if (!handle.trim()) return;
    setBusy(true);
    setError(null);
    setFound(null);
    try {
      setFound(await adminApi.findAccount(handle));
    } catch (err) {
      setError(spaceError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="team-accounts" className="mt-5 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <h2 id="team-accounts" className="nm-heading">Delete an account</h2>
      <form onSubmit={(e) => void find(e)} className="mt-3 flex gap-2">
        <input className="nm-field !min-h-11 min-w-0 flex-1 !py-2" aria-label="Handle of the account" placeholder="@handle" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={21} value={handle} onChange={(e) => setHandle(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={busy || !handle.trim()}>Find</Button>
      </form>
      {error ? <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">{error}</p> : null}
      {found ? (
        <div className="mt-3 rounded-2xl border-[1.5px] border-line p-3">
          <p className="m-0"><b>{found.person.name}</b> <span className="text-muted">{found.person.handle}</span></p>
          <p className="m-0 mt-0.5 text-[14px] text-muted">
            Joined {new Date(found.joined).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · {found.posts === 1 ? '1 post' : `${found.posts} posts`}
          </p>
          {found.on_team ? (
            <p className="m-0 mt-2 text-[14px] font-bold">On the team. Take them off the team first.</p>
          ) : (
            <DeleteAccount
              person={found.person}
              onDone={() => {
                setFound(null);
                setHandle('');
              }}
            />
          )}
        </div>
      ) : null}
    </section>
  );
}

/** "Delete account", then type their handle to be sure. Used here and on a report about them. */
export function DeleteAccount({ person, onDone, className = 'mt-3' }: { person: { name: string; handle: string }; onDone?: () => void; className?: string }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.deleteAccount(person.handle);
      say(`${person.name}’s account is deleted.`);
      void qc.invalidateQueries({ queryKey: ['admin'] });
      onDone?.();
    } catch (err) {
      setError(spaceError(err));
    } finally {
      setBusy(false);
    }
  };
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`${className} min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-rust-deep`}>
        Delete account
      </button>
    );
  return (
    <div role="alertdialog" aria-label={`Delete ${person.name}’s account?`} className={`${className} w-full rounded-2xl border-[1.5px] border-rust-deep p-3`}>
      <p className="m-0 font-bold">Delete {person.name}’s account?</p>
      <p className="m-0 mb-3 mt-1 text-[14px] text-muted">Their posts, comments, photos, letters and friendships go too. This can’t be undone.</p>
      <TypeToConfirm name={person.handle} busy={busy} onCancel={() => setSure(false)} onConfirm={() => void go()} />
      {error ? <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">{error}</p> : null}
    </div>
  );
}
