import type { ReactNode } from 'react';
import { Wordmark } from '@/ui';
import { env } from '@/lib/env';

/** The four parts of Niamind, with the same marks and colours as the website. */
const PARTS: { colour: string; title: string; line: string; icon: ReactNode }[] = [
  {
    colour: 'var(--color-butter)',
    title: 'Journal',
    line: 'Start with you. It’s only yours.',
    icon: (
      <>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 3v18" />
        <path d="M12 8h4M12 12h4" />
      </>
    ),
  },
  {
    colour: 'var(--color-mint)',
    title: 'Spaces',
    line: 'There’s a space for that.',
    icon: (
      <>
        <circle cx="8" cy="9" r="3.5" />
        <circle cx="16" cy="9" r="3.5" />
        <circle cx="12" cy="16" r="3.5" />
      </>
    ),
  },
  {
    colour: 'var(--color-peach)',
    title: 'Rooms',
    line: 'Live conversations. Catch them while they’re on.',
    icon: (
      <>
        <path d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
        <path d="M3 21h18" />
        <circle cx="14.5" cy="12" r="1" fill="currentColor" />
      </>
    ),
  },
  {
    colour: 'var(--color-lavender)',
    title: 'Letters',
    line: 'Write to your people.',
    icon: (
      <>
        <rect x="3" y="5.5" width="18" height="13" rx="2" />
        <path d="M3.5 7l8.5 6 8.5-6" />
      </>
    ),
  },
];

function siteLink(path: string) {
  return `${env.siteUrl}/${path}`;
}

function SiteLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="About Niamind" className={['flex flex-wrap gap-x-5 gap-y-1 text-sm', className].join(' ')}>
      <a href={siteLink('faq.html')} target="_blank" rel="noreferrer">
        Questions
      </a>
      <a href={siteLink('privacy.html')} target="_blank" rel="noreferrer">
        Privacy
      </a>
      <a href={siteLink('terms.html')} target="_blank" rel="noreferrer">
        Terms
      </a>
    </nav>
  );
}

/**
 * The frame of every signed-out screen. On wider screens the brand sits on the left and the form on the
 * right, both centred, so the page is balanced. On a phone it is the logo, then the form.
 */
export function AuthLayout({ title, intro, children }: { title: string; intro?: string; children?: ReactNode }) {
  return (
    <div className="min-h-dvh bg-cream md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-[#1B2240] text-[#FFFDF8] md:flex md:flex-col md:justify-between md:p-10 lg:p-14">
        <Wordmark tone="onDark" height={34} />
        <div className="max-w-[460px] py-10">
          <p className="m-0 font-hand text-[28px] leading-tight text-[#F5C242]">
            different communities, different vibes
          </p>
          <p className="m-0 mt-2 font-display text-[44px] font-extrabold leading-[1.04] tracking-tight lg:text-[52px]">
            Pull up a chair.
          </p>
          <ul className="m-0 mt-9 flex list-none flex-col gap-4 p-0">
            {PARTS.map((p) => (
              <li key={p.title} className="flex items-center gap-4">
                <span
                  className="grid size-11 flex-none place-items-center rounded-full border-[1.5px] border-[#FFFDF8]/80 text-[#1B2240]"
                  style={{ background: p.colour }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="21"
                    height="21"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {p.icon}
                  </svg>
                </span>
                <span>
                  <span className="block font-bold">{p.title}</span>
                  <span className="block text-[15px] text-[#FFFDF8]/75">{p.line}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <SiteLinks className="text-[#FFFDF8]/75 [&_a]:text-[#FFFDF8]/85 [&_a:hover]:text-[#FFFDF8]" />
      </aside>

      <div
        className="flex min-h-dvh flex-col items-center justify-center px-5 py-10 md:px-10"
        style={{ paddingTop: 'max(2.5rem, env(safe-area-inset-top))' }}
      >
        <header className="mb-7 flex flex-col items-center gap-2 text-center md:hidden">
          <Wordmark height={34} />
          <p className="m-0 font-hand text-[22px] leading-none text-rust">less audience, more people</p>
        </header>
        <main className="w-full max-w-[440px] rounded-[26px] border-[1.5px] border-ink bg-paper p-6 shadow-hard md:p-8">
          <h1 className="m-0 font-display text-[28px] font-bold leading-tight tracking-tight">{title}</h1>
          {intro ? <p className="m-0 mt-1.5 text-[16px] leading-snug text-muted">{intro}</p> : null}
          {children}
        </main>
        <SiteLinks className="mt-6 justify-center text-muted md:hidden" />
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mb-0 mt-4 rounded-2xl border-2 border-rust bg-peach px-4 py-3 text-[15px] font-semibold">
      {message}
    </p>
  );
}

/** "Or with your email" with a line either side, between the provider buttons and the form. */
export function OrDivider({ label = 'or with your email' }: { label?: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-sm font-semibold text-muted" role="separator">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** The agreement line, with the terms and privacy policy one tap away. */
export function TermsLabel() {
  return (
    <span>
      I agree to the{' '}
      <a href={siteLink('terms.html')} target="_blank" rel="noreferrer" className="font-bold text-link">
        Terms
      </a>{' '}
      and the{' '}
      <a href={siteLink('privacy.html')} target="_blank" rel="noreferrer" className="font-bold text-link">
        Privacy policy
      </a>
      .
    </span>
  );
}
