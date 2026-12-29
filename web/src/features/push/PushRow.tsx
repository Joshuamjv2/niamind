import { useState } from 'react';
import { browser } from '@/data/push/browser';
import { usePush } from '@/data/push/push';
import { useAuth } from '@/features/auth/store';
import { Button } from '@/ui';
import { turnOn } from './pushSteps';

const said = (user: string) => `niamind.push.no.${user}`;
const saidNo = (user: string) => {
  try {
    return !!localStorage.getItem(said(user));
  } catch {
    return false;
  }
};

/** At the top of Updates, until notifications are on here or they say no thanks. Never where they can't work. */
export function PushRow() {
  const user = useAuth((s) => s.user?.id);
  const { key, on } = usePush();
  const [gone, setGone] = useState(() => !!user && saidNo(user));
  if (!user || !key || on || gone || !['ready', 'home', 'inapp'].includes(browser.place())) return null;
  const phone = /iPhone|iPod|Android.*Mobile/.test(navigator.userAgent);
  return (
    <section
      aria-label="Notifications"
      className="mt-2 flex items-center gap-1.5 rounded-[20px] border-[1.5px] border-ink bg-butter py-2.5 pl-4 pr-1.5 shadow-[2px_2px_0_var(--color-shadow)]"
    >
      <p className="m-0 flex-1 font-bold leading-snug">Get these on your {phone ? 'phone' : 'screen'}</p>
      <Button className="!min-h-11 !px-5 text-[15px]" onClick={() => void turnOn(user)}>
        Turn on
      </Button>
      <button
        type="button"
        aria-label="No thanks"
        onClick={() => {
          try {
            localStorage.setItem(said(user), '1');
          } catch {
            /* it'll be there next time */
          }
          setGone(true);
        }}
        className="grid size-11 flex-none place-items-center rounded-full bg-transparent text-[22px] leading-none text-ink"
      >
        ×
      </button>
    </section>
  );
}
