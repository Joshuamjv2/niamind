import { useState } from 'react';
import { useRouter } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/data/api/auth';
import type { ApiSession } from '@/data/api/dto';
import { ago } from '@/data/api/http';
import { describeError } from '@/features/auth/messages';
import { useAuth } from '@/features/auth/store';
import { Button, Sheet, useToast } from '@/ui';

const key = ['auth', 'sessions'] as const;

function Device({ s }: { s: Pick<ApiSession, 'kind' | 'here'> }) {
  return (
    <span
      aria-hidden="true"
      className={[
        'grid size-11 flex-none place-items-center rounded-full border-[1.5px] border-ink',
        s.here ? 'bg-mint' : 'bg-butter',
      ].join(' ')}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {s.kind === 'computer' ? (
          <>
            <rect x="3" y="4.5" width="18" height="12" rx="2" />
            <path d="M8.5 20h7M12 16.5V20" />
          </>
        ) : (
          <>
            <rect x={s.kind === 'phone' ? 7 : 5} y="2.5" width={s.kind === 'phone' ? 10 : 14} height="19" rx="2.5" />
            <path d="M11 18.5h2" />
          </>
        )}
      </svg>
    </span>
  );
}

/** One phone can sign in more than once: Safari, its Home Screen app, a private tab, or after clearing its cookies.
 *  Those that look the same are one line, with this one on its own. */
type Line = ApiSession & { ids: string[] };
export function lines(list: ApiSession[]): Line[] {
  const out: Line[] = [];
  for (const s of list) {
    const same = s.here ? undefined : out.find((l) => !l.here && l.name === s.name);
    if (same) same.ids.push(s.id);
    else out.push({ ...s, ids: [s.id] });
  }
  return out;
}

/** Signing out here, and one line that opens the list of phones and browsers you're signed in on. */
export function SignedInCard() {
  const router = useRouter();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const signOut = useAuth((s) => s.signOut);
  const { data = [] } = useQuery({ queryKey: key, queryFn: authApi.sessions });
  const list = lines(data);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const others = list.filter((s) => !s.here);
  const here = list.find((s) => s.here);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      say(done);
    } catch (e) {
      say(describeError(e));
    } finally {
      await qc.invalidateQueries({ queryKey: key });
      setBusy(false);
    }
  };

  return (
    <section className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper p-4">
      <h2 className="m-0 font-display text-[20px] font-bold tracking-tight">Signed in</h2>
      {list.length ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="mt-1.5 flex min-h-16 w-full items-center gap-3 bg-transparent p-0 text-left text-ink"
        >
          <Device s={here ?? list[0]!} />
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{list.length === 1 ? '1 device' : `${list.length} devices`}</span>
            <span className="block text-sm text-muted">
              {!others.length ? 'Just this one' : here ? `This one, and ${others.length} more` : 'See them all'}
            </span>
          </span>
          <span aria-hidden="true" className="text-2xl">
            ›
          </span>
        </button>
      ) : null}
      <Button
        variant="secondary"
        className="mt-2.5"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void signOut().then(() => router.history.push('/auth/login'));
        }}
      >
        Sign out
      </Button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Where you’re signed in">
        <ul className="m-0 list-none p-0">
          {list.map((s) => (
            <li key={s.id} className="flex items-center gap-3 border-b border-dashed border-line py-3 last:border-b-0">
              <Device s={s} />
              <span className="min-w-0 flex-1">
                <span className="block font-bold leading-tight">
                  {s.name}
                  {s.here ? (
                    <span className="ml-2 whitespace-nowrap rounded-full bg-mint px-2.5 py-0.5 text-[12.5px] font-bold">
                      This one
                    </span>
                  ) : null}
                </span>
                <span className="block text-sm text-muted">
                  {s.here ? 'Now' : ago(s.last_at)}
                  {s.ids.length > 1 ? ` · signed in ${s.ids.length} times` : ''}
                </span>
              </span>
              {s.here ? null : (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Sign out ${s.name}`}
                  onClick={() => void run(() => authApi.endSessions(s.ids), `Signed out of ${s.name}.`)}
                  className="inline-flex min-h-11 flex-none items-center rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink disabled:opacity-60"
                >
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
        {others.length ? (
          <Button
            variant="secondary"
            className="mt-3 w-full"
            disabled={busy}
            onClick={() => void run(authApi.endOtherSessions, 'Signed out everywhere else.')}
          >
            Sign out everywhere else
          </Button>
        ) : null}
      </Sheet>
    </section>
  );
}
