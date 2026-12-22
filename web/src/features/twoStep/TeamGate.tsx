import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { twoStepApi, twoStepKey } from '@/data/api/twoStep';
import { describeError } from '@/features/auth/messages';
import { useAuth } from '@/features/auth/store';
import { CodeForm } from './CodeForm';
import { SetUpFirst } from './SetUp';

const card = 'mt-3.5 max-w-[480px] rounded-3xl border-[1.5px] border-ink bg-paper p-5';

/** What the team sees only after two-step sign-in is set up, and a code was given in the last 30 days. */
export function TeamGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: twoStepKey, queryFn: twoStepApi.status });
  // stays on the backup codes until they're saved, even though it's on by then
  const [settingUp, setSettingUp] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });

  if (status.isPending) return <p className="nm-muted mt-4">One moment…</p>;
  if (!status.data)
    return (
      <p role="alert" className="mt-4 font-bold text-rust-deep">
        {describeError(status.error)}
      </p>
    );
  if (settingUp || (!status.data.on && !status.data.open))
    return (
      <div className={card}>
        <SetUpFirst onStart={() => setSettingUp(true)} onDone={() => void refresh().then(() => setSettingUp(false))} />
      </div>
    );
  if (!status.data.open)
    return (
      <div className={card}>
        <h2 className="m-0 mb-4 font-display text-[25px] font-bold tracking-tight">Your 6 digits</h2>
        <CodeForm
          button="Open the Team page"
          trust
          backup
          onCode={async (code, trust) => {
            useAuth.getState().acceptSession(await twoStepApi.again(code, trust));
            await refresh();
          }}
        />
      </div>
    );
  return children;
}
