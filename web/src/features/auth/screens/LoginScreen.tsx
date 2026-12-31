import { useState, type FormEvent } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { Button, Field, PasswordField, Sheet } from '@/ui';
import { authApi } from '@/data/api/auth';
import { isApiError } from '@/data/http/errors';
import { fullDay } from '@/lib/fullDay';
import { safeNext } from '@/lib/safeNext';
import { AuthLayout, FormError } from '../AuthLayout';
import { OAuthButtons } from '../OAuthButtons';
import { describeError, fieldErrors } from '../messages';
import { useAuth } from '../store';

export function LoginScreen({ next }: { next?: string }) {
  const router = useRouter();
  const accept = useAuth((s) => s.acceptSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [goes, setGoes] = useState<string | null>(null); // it's being deleted: when

  async function signIn(keep = false) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const auth = await authApi.login({ email: email.trim(), password, ...(keep ? { keep } : {}) });
      if ('two_step' in auth) return void router.navigate({ to: '/auth/two-step', search: next ? { next } : {} });
      accept(auth);
      router.history.push(safeNext(next));
    } catch (err) {
      const at = isApiError(err) && err.code === 'account_pending_deletion' ? err.details.goes_at : null;
      if (typeof at === 'string') return void setGoes(at);
      setGoes(null);
      setFields(fieldErrors(err));
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Welcome back" intro="Sign in to pick up where you left off.">
      <OAuthButtons returnTo={safeNext(next)} />
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void signIn();
        }}
        noValidate
      >
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fields.email}
          required
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fields.password}
          required
        />
        <p className="m-0 mt-2 text-right text-[15px]">
          <Link to="/auth/forgot" className="font-bold text-link">
            Forgot your password?
          </Link>
        </p>
        <FormError message={error} />
        <Button type="submit" className="mt-4 w-full" disabled={busy || !email || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="m-0 mt-6 border-t border-line pt-5 text-center">
        New here?{' '}
        <Link to="/auth/signup" className="font-bold text-link">
          Create an account
        </Link>
      </p>
      <Sheet open={!!goes} onClose={() => setGoes(null)} title="Welcome back">
        {goes ? (
          <>
            <p className="m-0 text-[17px] leading-snug">
              Your account goes on <b>{fullDay(goes)}</b>.
            </p>
            <div className="mt-5 flex gap-2">
              <Button variant="quiet" className="!text-ink" onClick={() => setGoes(null)}>
                Let it go
              </Button>
              <Button className="flex-1" disabled={busy} onClick={() => void signIn(true)}>
                {busy ? 'Signing in…' : 'Keep my account'}
              </Button>
            </div>
          </>
        ) : null}
      </Sheet>
    </AuthLayout>
  );
}
