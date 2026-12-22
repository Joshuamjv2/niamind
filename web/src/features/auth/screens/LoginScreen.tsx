import { useState, type FormEvent } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { Button, Field, PasswordField } from '@/ui';
import { authApi } from '@/data/api/auth';
import { isApiError } from '@/data/http/errors';
import { safeNext } from '@/lib/safeNext';
import { AuthLayout, FormError } from '../AuthLayout';
import { OAuthButtons } from '../OAuthButtons';
import { Turnstile } from '../Turnstile';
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
  const [needsCheck, setNeedsCheck] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const auth = await authApi.login({ email: email.trim(), password, turnstile_token: token ?? undefined });
      if ('two_step' in auth) return void router.navigate({ to: '/auth/two-step', search: next ? { next } : {} });
      accept(auth);
      router.history.push(safeNext(next));
    } catch (err) {
      if (isApiError(err) && (err.code === 'bot_check_required' || err.code === 'bot_check_failed')) {
        setNeedsCheck(true);
        setToken(null);
        setResetSignal((n) => n + 1);
      }
      setFields(fieldErrors(err));
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Welcome back" intro="Sign in to pick up where you left off.">
      <OAuthButtons returnTo={safeNext(next)} />
      <form onSubmit={submit} noValidate>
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
        {needsCheck ? <Turnstile onToken={setToken} resetSignal={resetSignal} /> : null}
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
    </AuthLayout>
  );
}
