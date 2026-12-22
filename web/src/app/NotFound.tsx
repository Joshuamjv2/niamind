import { Link } from '@tanstack/react-router';
import { Wordmark } from '@/ui';

/** Any address the app doesn't know: say so plainly and offer the way home. */
export function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-6 pb-10 pt-6">
      <Link to="/" aria-label="Niamind, home" className="self-start">
        <Wordmark height={26} title={null} />
      </Link>
      <div className="my-auto py-10">
        <p className="nm-label m-0 text-[30px] font-semibold" aria-hidden="true">
          nothing here
        </p>
        <h1 className="m-0 mt-1 font-display text-[34px] font-bold leading-tight tracking-tight">
          This page isn’t here.
        </h1>
        <p className="mt-2 text-muted">The link may be old, or it may have been mistyped.</p>
        <Link
          to="/"
          className="nm-press mt-5 inline-flex min-h-12 items-center rounded-full border-[1.5px] border-ink bg-teal px-6 font-bold text-white no-underline"
        >
          Go home
        </Link>
      </div>
    </main>
  );
}
