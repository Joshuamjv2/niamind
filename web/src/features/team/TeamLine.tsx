import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { TeamPart } from './parts';

/** One line on the Team page: what it is, a word about it, and how many are waiting. */
export function TeamLine({
  to,
  bg,
  art,
  title,
  under,
  waiting,
}: {
  to: TeamPart;
  bg: string;
  art: ReactNode;
  title: string;
  under: string;
  waiting?: number;
}) {
  return (
    <Link
      to="/team/$part"
      params={{ part: to }}
      className="flex min-h-16 items-center gap-3 border-b-[1.5px] border-dashed border-line py-3 text-ink no-underline last:border-b-0"
    >
      <span
        aria-hidden="true"
        className={['grid size-11 flex-none place-items-center rounded-full border-[1.5px] border-ink', bg].join(' ')}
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
          {art}
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{title}</span>
        <span className="block truncate text-sm text-muted">{under}</span>
      </span>
      {waiting ? (
        <span className="grid min-h-7 min-w-7 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-mustard px-1.5 text-sm font-extrabold">
          {waiting}
        </span>
      ) : null}
      <span aria-hidden="true" className="text-2xl">
        ›
      </span>
    </Link>
  );
}
