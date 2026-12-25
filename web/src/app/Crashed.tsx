import { useEffect } from 'react';
import { Link, useRouter, useRouterState, type ErrorComponentProps } from '@tanstack/react-router';
import { Button } from '@/ui';
import { liftSplash } from './boot';
import { tellTeam } from './crash';

/** A screen that broke. The rest of the app stays where it was, and the team hears about it. */
export function Crashed({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const screen = useRouterState({ select: (s) => s.matches.at(-1)?.routeId ?? '' });
  useEffect(() => tellTeam(error, true, screen), [error, screen]);
  useEffect(liftSplash, []);
  return (
    <div role="alert" className="mx-auto max-w-[480px] px-5 py-14">
      <h1 className="m-0 font-display text-[30px] font-bold leading-tight tracking-tight">
        This page stopped working.
      </h1>
      <div className="mt-5 flex items-center gap-4">
        <Button
          onClick={() => {
            reset();
            void router.invalidate();
          }}
        >
          Try again
        </Button>
        <Link to="/" className="inline-flex min-h-11 items-center font-bold text-ink">
          Go home
        </Link>
      </div>
    </div>
  );
}
