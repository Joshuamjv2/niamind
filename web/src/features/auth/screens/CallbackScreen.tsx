import { useEffect, useRef, useState } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { Button, useToast } from '@/ui';
import { safeNext } from '@/lib/safeNext';
import { AuthLayout } from '../AuthLayout';
import { messageForCode } from '../messages';
import { useAuth } from '../store';

type Search = { status?: string; code?: string; return_to?: string };

/**
 * Where Google/Apple send people back to. The address only says what happened (ok, signup, code, linked, error):
 * the sign-in itself arrived as a cookie, which the app turns into a session exactly as on any page load.
 */
export function CallbackScreen({ status, code, return_to }: Search) {
  const router = useRouter();
  const say = useToast((s) => s.say);
  const [failed, setFailed] = useState<string | null>(status === 'error' || !status ? (code ?? 'oauth_failed') : null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current || failed) return;
    ran.current = true;
    if (status === 'signup') {
      router.history.replace('/auth/finish');
      return;
    }
    if (status === 'code') {
      void router.navigate({ to: '/auth/two-step', search: return_to ? { next: return_to } : {}, replace: true });
      return;
    }
    void useAuth
      .getState()
      .retry() // turns the new cookie into a session
      .then(() => {
        if (useAuth.getState().status !== 'signedIn') {
          setFailed('oauth_failed');
          return;
        }
        if (status === 'linked') {
          say('Connected. You can now sign in either way.');
          router.history.replace('/settings');
        } else {
          router.history.replace(safeNext(return_to));
        }
      });
  }, [status, return_to, failed, router, say]);

  if (failed) {
    return (
      <AuthLayout title="We could not sign you in">
        <p className="m-0 mt-2" role="alert">
          {messageForCode(failed)}
        </p>
        <Link to="/auth/login" className="mt-5 block">
          <Button className="w-full">Back to sign in</Button>
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="One moment…">
      <p className="m-0 mt-2 text-muted" role="status">
        Finishing signing you in.
      </p>
    </AuthLayout>
  );
}
