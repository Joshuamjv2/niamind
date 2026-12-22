import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '@/data/api/admin';
import { fieldErrors } from '@/features/auth/messages';
import { spaceError } from '@/features/spaces/messages';
import { Button, useToast } from '@/ui';

const field = 'nm-field !min-h-11 !py-2';

/** Niamind's own accounts (@niamind and the like). Only we can have those handles; no password is ever set here. */
export function TeamOwn() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: accounts = [] } = useQuery({ queryKey: ['admin', 'own'], queryFn: adminApi.ownAccounts });
  const { data: others = [] } = useQuery({ queryKey: ['admin', 'pretending'], queryFn: adminApi.pretending });
  const [open, setOpen] = useState(false);
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const start = (h = '', n = 'Niamind') => {
    setHandle(h);
    setName(n);
    setEmail('');
    setError('');
    setOpen(true);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await adminApi.setUpOwn({ handle: handle.trim(), name: name.trim(), email: email.trim() });
      setOpen(false);
      say('Done. Now choose its password with “Forgot your password?”.');
      await qc.invalidateQueries({ queryKey: ['admin', 'own'] });
    } catch (err) {
      setError(Object.values(fieldErrors(err))[0] ?? spaceError(err));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="team-own" className="mt-3 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <h2 id="team-own" className="nm-heading">
        Niamind’s own accounts
      </h2>
      <ul className="m-0 mt-2 list-none p-0">
        {accounts.map((a) => (
          <li key={a.handle} className="flex min-h-12 items-center gap-2 border-b-[1.5px] border-dashed border-line">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <b>{a.name}</b> <span className="text-muted">{a.handle}</span>
            </span>
            {a.ready ? null : (
              <button
                type="button"
                onClick={() => start(a.handle, a.name)}
                aria-label={`Set up ${a.handle}`}
                className="min-h-10 flex-none rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold"
              >
                Set up
              </button>
            )}
          </li>
        ))}
      </ul>
      {open ? (
        <form onSubmit={(e) => void save(e)} className="mt-3 flex flex-col gap-3">
          <input
            className={field}
            aria-label="Handle"
            placeholder="@niamind_…"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={21}
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
          />
          <input
            className={field}
            aria-label="Name"
            placeholder="Name"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className={field}
            type="email"
            aria-label="Email"
            placeholder="Email you can open"
            autoCapitalize="none"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {error ? (
            <p role="alert" className="m-0 text-sm font-bold text-rust-deep">
              {error}
            </p>
          ) : null}
          <div className="mt-1 flex gap-2.5">
            <Button type="submit" disabled={busy || !handle.trim() || !name.trim() || !email.trim()}>
              Save
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" className="mt-3" onClick={() => start()}>
          New account
        </Button>
      )}
      {others.length ? (
        <>
          <h3 className="m-0 mt-4 text-[15px] font-bold">Not ours, but called Niamind</h3>
          <ul className="m-0 mt-1 list-none p-0">
            {others.map((o) => (
              <li key={o.handle} className="py-1 [overflow-wrap:anywhere]">
                <b>{o.name}</b> <span className="text-muted">{o.handle}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
