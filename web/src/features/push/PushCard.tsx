import { useState } from 'react';
import { browser } from '@/data/push/browser';
import { pushOff, setChoices, usePush } from '@/data/push/push';
import { useAuth } from '@/features/auth/store';
import { Switch, useToast } from '@/ui';
import { turnOn } from './pushSteps';

/** Settings: notifications on this device. The switch always answers: if this browser can't yet, it says what to do. */
export function PushCard() {
  const user = useAuth((s) => s.user?.id);
  const { on, quiet, hide } = usePush();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    try {
      await what();
    } catch {
      say('That did not work. Try again.');
    }
    setBusy(false);
  };
  return (
    <div className="mt-2">
      <Switch
        on={on}
        disabled={busy}
        label="On this device"
        sub="Letters, friends, rooms and spaces"
        onChange={(v) => void run(() => (v ? turnOn(user) : pushOff()))}
      />
      {on ? (
        <>
          <Switch
            on={quiet}
            disabled={busy}
            label="Quiet at night"
            sub="10 pm to 7 am"
            onChange={(v) => void run(() => setChoices(user, { quiet: v }))}
          />
          <Switch
            on={hide}
            disabled={busy}
            label="Hide names on the lock screen"
            onChange={(v) => void run(() => setChoices(user, { hide: v }))}
          />
        </>
      ) : null}
      {!on && browser.place() === 'blocked' ? (
        <p className="m-0 px-1 text-[15px] text-muted">Blocked in this browser’s settings.</p>
      ) : null}
    </div>
  );
}
