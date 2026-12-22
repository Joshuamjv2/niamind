import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { twoStepApi, type TwoStepStart } from '@/data/api/twoStep';
import { useAuth } from '@/features/auth/store';
import { Button, useToast } from '@/ui';
import { BackupCodes } from './BackupCodes';
import { CodeForm } from './CodeForm';

const onPhone = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const appLink = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent)
    ? 'https://apps.apple.com/app/google-authenticator/id388497605'
    : 'https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2';

function Square({ rows }: { rows: string[] }) {
  const d = rows.flatMap((r, y) => [...r].map((c, x) => (c === '1' ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  // always dark on light, whatever the theme: phones can't read it the other way round
  return (
    <svg
      role="img"
      aria-label="Square code to scan"
      viewBox={`-3 -3 ${rows.length + 6} ${rows.length + 6}`}
      className="mx-auto mt-4 block w-[204px] rounded-2xl border-[1.5px] border-ink bg-[#FFFDF8]"
      shapeRendering="crispEdges"
    >
      <path d={d} fill="#1B2240" />
    </svg>
  );
}

function Step({ n, of, title, children }: { n: number; of: number; title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="m-0 mb-1 text-sm font-bold text-muted">
        {n} of {of}
      </p>
      <h2 className="m-0 mb-4 font-display text-[25px] font-bold leading-[1.12] tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/**
 * Add Niamind to the authenticator app, check it works, keep the backup codes.
 * `first`: what start() gave. `moving`: a new phone, so the backup codes they have still work.
 */
export function SetUp({
  first,
  moving = false,
  onDone,
}: {
  first: TwoStepStart;
  moving?: boolean;
  onDone: () => void;
}) {
  const say = useToast((s) => s.say);
  const [step, setStep] = useState<'add' | 'check' | 'codes'>('add');
  const [square, setSquare] = useState(!onPhone());
  const [codes, setCodes] = useState<string[]>([]);
  const of = moving ? 2 : 3;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(first.secret);
      say('Copied.');
    } catch {
      say(first.secret); // nowhere to copy to: at least they can read it
    }
  };

  if (step === 'codes')
    return (
      <Step n={3} of={of} title="Keep these safe">
        <BackupCodes codes={codes} onDone={onDone} />
      </Step>
    );
  if (step === 'check')
    return (
      <Step n={2} of={of} title="Type the 6 digits it shows">
        <CodeForm
          button={moving ? 'Use this phone' : 'Turn it on'}
          onCode={async (code) => {
            const r = await twoStepApi.confirm(code);
            useAuth.getState().acceptSession(r.auth); // everywhere else is signed out; here carries on
            if (r.codes.length) {
              setCodes(r.codes);
              setStep('codes');
            } else onDone();
          }}
        />
        <button
          type="button"
          onClick={() => setStep('add')}
          className="mt-2 min-h-11 w-full bg-transparent p-0 text-[15px] font-bold text-link"
        >
          Back
        </button>
      </Step>
    );
  return (
    <Step
      n={1}
      of={of}
      title={square ? 'Scan this with your authenticator app' : 'Add Niamind to your authenticator app'}
    >
      {square ? (
        <>
          <Square rows={first.qr} />
          <button
            type="button"
            onClick={() => void copy()}
            className="mt-2 min-h-11 w-full bg-transparent p-0 text-[15px] font-bold text-link"
          >
            Can’t scan it? Copy the key
          </button>
        </>
      ) : (
        <div className="grid gap-3">
          <a
            href={first.uri}
            className="nm-press inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white no-underline shadow-[2px_2px_0_var(--color-shadow)]"
          >
            Open my app
          </a>
          <Button variant="secondary" onClick={() => void copy()}>
            Copy the key
          </Button>
          <a
            href={appLink()}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center justify-center text-[15px] font-bold text-link"
          >
            Get Google Authenticator
          </a>
          <button
            type="button"
            onClick={() => setSquare(true)}
            className="-mt-2 min-h-11 bg-transparent p-0 text-[15px] font-bold text-link"
          >
            Scan it with another phone
          </button>
        </div>
      )}
      <Button className="mt-3 w-full" onClick={() => setStep('check')}>
        Next
      </Button>
    </Step>
  );
}

const Lock = () => (
  <svg
    aria-hidden="true"
    width="96"
    height="88"
    viewBox="0 0 96 88"
    fill="none"
    stroke="var(--color-ink)"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="mx-auto block"
  >
    <rect x="38" y="6" width="44" height="76" rx="9" fill="var(--color-cream)" />
    <path d="M54 74h12M48 34h24M48 45h15M20 40v-8a11 11 0 0 1 22 0v8" />
    <rect x="12" y="40" width="38" height="31" rx="7" fill="var(--color-mustard)" />
    <path d="M31 53v6" />
  </svg>
);

/** The first time: why the page is closed, and the way in. */
export function SetUpFirst({ onStart, onDone }: { onStart: () => void; onDone: () => void }) {
  const start = useMutation({ mutationFn: () => twoStepApi.start(), onSuccess: onStart });
  const say = useToast((s) => s.say);
  if (start.data) return <SetUp first={start.data} onDone={onDone} />;
  return (
    <div className="text-center">
      <Lock />
      <h2 className="m-0 mt-3 font-display text-[25px] font-bold tracking-tight">Two-step sign-in</h2>
      <p className="m-0 mt-1.5 text-muted">The Team page opens once this is on.</p>
      <Button
        className="mt-5 w-full"
        disabled={start.isPending}
        onClick={() => start.mutate(undefined, { onError: () => say('That did not work. Try again.') })}
      >
        Set it up
      </Button>
    </div>
  );
}
