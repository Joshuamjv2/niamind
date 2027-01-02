import { useState } from 'react';
import { Button } from '@/ui';
import { confirmEmail } from './ConfirmEmail';
import { useAuth } from './store';

const LATER = 7 * 24 * 60 * 60_000;
const key = (user: string) => `niamind.confirm.later.${user}`;
const putOff = (user: string) => {
  try {
    return Date.now() - Number(localStorage.getItem(key(user)) ?? 0) < LATER;
  } catch {
    return false;
  }
};

/** On Home until their email is confirmed. Nothing waits for it: × puts it away for a week. */
export function ConfirmRow() {
  const user = useAuth((s) => s.user);
  const [gone, setGone] = useState(() => !!user && putOff(user.id));
  if (!user || user.email_verified || gone) return null;
  return (
    <section
      aria-label="Your email"
      className="mb-1 mt-2 flex items-center gap-1.5 rounded-[20px] border-[1.5px] border-ink bg-butter py-2.5 pl-4 pr-1.5 shadow-[2px_2px_0_var(--color-shadow)]"
    >
      <p className="m-0 min-w-0 flex-1 font-bold leading-snug">
        Confirm your email
        <span className="block text-[14px] font-normal">It’s your way back in if you forget your password.</span>
      </p>
      <Button className="!min-h-11 !px-5 text-[15px]" onClick={() => void confirmEmail()}>
        Confirm
      </Button>
      <button
        type="button"
        aria-label="Later"
        onClick={() => {
          try {
            localStorage.setItem(key(user.id), String(Date.now()));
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
