import { useState } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { twoStepApi } from '@/data/api/twoStep';
import { isApiError } from '@/data/http/errors';
import { CodeForm } from '@/features/twoStep/CodeForm';
import { safeNext } from '@/lib/safeNext';
import { AuthLayout } from '../AuthLayout';
import { useAuth } from '../store';

/** After the password (or Google/Apple), for the team: the 6 digits from their app. */
export function TwoStepScreen({ next }: { next?: string }) {
  const router = useRouter();
  const [late, setLate] = useState(false);
  if (late)
    return (
      <AuthLayout title="That took too long">
        <Link
          to="/auth/login"
          search={next ? { next } : {}}
          className="nm-press mt-5 flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white no-underline shadow-[2px_2px_0_var(--color-shadow)]"
        >
          Sign in again
        </Link>
      </AuthLayout>
    );
  return (
    <AuthLayout title="Your 6 digits">
      <div className="mt-4">
        <CodeForm
          button="Sign in"
          trust
          backup
          onCode={async (code, trust) => {
            try {
              useAuth.getState().acceptSession(await twoStepApi.signIn(code, trust));
              router.history.push(safeNext(next));
            } catch (e) {
              if (isApiError(e) && e.code === 'two_step_start_over') return setLate(true);
              throw e;
            }
          }}
        />
      </div>
    </AuthLayout>
  );
}
