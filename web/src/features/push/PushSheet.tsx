import { useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from '@/features/auth/store';
import { isApple } from '@/data/push/browser';
import { Button, Sheet } from '@/ui';
import { turnOn, usePushSheet, type PushStep } from './pushSteps';

const TITLES: Record<PushStep, string> = {
  letter: 'Your letter is on its way',
  hello: 'Turn on notifications?',
  home: 'Add Niamind to your Home Screen',
  inapp: 'Open Niamind in your browser',
  old: 'Your iPhone needs an update',
  blocked: 'Notifications are blocked',
  none: 'Not in this browser',
};

export function PushSheet() {
  const { step, go } = usePushSheet();
  return (
    <Sheet open={!!step} onClose={() => go(null)} title={step ? TITLES[step] : ''}>
      {step ? <Body key={step} step={step} /> : null}
    </Sheet>
  );
}

const P = ({ children }: { children: ReactNode }) => <p className="m-0 mb-3.5">{children}</p>;
const Two = ({ children }: { children: ReactNode }) => (
  <div className="mt-4 flex flex-wrap gap-2.5 [&>*]:flex-1">{children}</div>
);

function Body({ step }: { step: PushStep }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []); // a new step: a keyboard or screen reader starts from its top
  return (
    <div ref={ref} tabIndex={-1} className="pt-2 text-[16px] leading-relaxed outline-none">
      <Step step={step} />
    </div>
  );
}

function Step({ step }: { step: PushStep }) {
  const { go, who } = usePushSheet();
  const user = useAuth((s) => s.user?.id);
  const on = (
    <Two>
      <Button variant="secondary" onClick={() => go(null)}>
        Not now
      </Button>
      <Button onClick={() => user && void turnOn(user)}>Turn on</Button>
    </Two>
  );
  const close = (
    <Button variant="secondary" className="mt-2 w-full" onClick={() => go(null)}>
      Close
    </Button>
  );
  switch (step) {
    case 'letter':
      return (
        <>
          <P>
            Want to know when {who || 'they'} {who ? 'writes' : 'write'} back?
          </P>
          {on}
        </>
      );
    case 'hello':
      return (
        <>
          <P>For letters, friends, rooms and spaces, even when Niamind is closed. Never for likes or comments.</P>
          {on}
        </>
      );
    case 'home':
      return (
        <>
          <HomeSteps />
          {close}
        </>
      );
    case 'inapp':
      return (
        <>
          <P>
            You’re inside another app, which can’t show notifications. Open its menu (···), then choose{' '}
            {isApple() ? 'Open in Safari' : 'Open in browser'}.
          </P>
          {close}
        </>
      );
    case 'old':
      return (
        <>
          <P>Notifications need iOS 16.4 or newer.</P>
          {close}
        </>
      );
    case 'blocked':
      return (
        <>
          <P>
            Allow notifications for Niamind in {isApple() ? 'your phone’s Settings' : 'this browser’s settings'}, then
            turn them on here.
          </P>
          {close}
        </>
      );
    case 'none':
      return (
        <>
          <P>This browser can’t show notifications. Try another one.</P>
          {close}
        </>
      );
  }
}

const Icon = ({ d }: { d: string }) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);

function HomeSteps() {
  const chrome = /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
  /* oxlint-disable react/jsx-key -- a table of steps, not a list of elements */
  const steps: [ReactNode, string, string?][] = [
    [
      <Icon d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" />,
      chrome ? 'Tap Share, next to the address' : 'Tap Share in Safari’s bar',
      chrome ? undefined : 'No bar? Scroll up a little. On newer iPhones, tap ··· first.',
    ],
    [
      <Icon d="M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM12 8v8M8 12h8" />,
      'Scroll down to Add to Home Screen',
      'Not there? Tap Edit Actions at the very end and add it.',
    ],
    [<img src="/icon-192.png" alt="" className="size-7 rounded-[7px]" />, 'Open Niamind from there and sign in'],
  ];
  /* oxlint-enable react/jsx-key */
  return (
    <ol className="m-0 mb-4 list-none p-0">
      {steps.map(([mark, words, more]) => (
        <li
          key={words}
          className="flex min-h-14 items-center gap-3.5 border-b-[1.5px] border-dashed border-line py-2 font-bold leading-snug"
        >
          <span
            aria-hidden="true"
            className="grid size-10 flex-none place-items-center rounded-xl border-[1.5px] border-ink bg-paper"
          >
            {mark}
          </span>
          <span>
            {words}
            {more ? <span className="block text-[15px] font-medium text-muted">{more}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
