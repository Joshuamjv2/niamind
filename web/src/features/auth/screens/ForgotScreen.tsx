import { useState, type FormEvent } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { Button, Field, PasswordField, useToast } from '@/ui';
import { authApi } from '@/data/api/auth';
import { AuthLayout, FormError } from '../AuthLayout';
import { Turnstile } from '../Turnstile';
import { useAuth } from '../store';
import { describeError, fieldErrors } from '../messages';

/** Two steps on one screen: ask for a code, then use it. */
export function ForgotScreen() {
  const router = useRouter();
  const say = useToast((s) => s.say);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  async function ask(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.forgot(email.trim(), token ?? undefined);
      setStep('code');
    } catch (err) {
      setError(describeError(err));
      setToken(null);
      setResetSignal((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  async function reset(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await authApi.reset({ email: email.trim(), code: code.trim(), new_password: password });
      if (useAuth.getState().status === 'signedIn') await useAuth.getState().signOut(); // the reset ended this session
      say('Password changed. Please sign in with it.');
      router.history.push('/auth/login');
    } catch (err) {
      const f = fieldErrors(err);
      setFields(f);
      setError(Object.keys(f).length ? null : describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'email') {
    return (
      <AuthLayout title="Forgot your password?" intro="Tell us your email and we will send a 6-digit code.">
        <form onSubmit={ask} noValidate>
          <Field
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Turnstile onToken={setToken} resetSignal={resetSignal} />
          <FormError message={error} />
          <Button type="submit" className="mt-5 w-full" disabled={busy || !email}>
            {busy ? 'Sending…' : 'Send the code'}
          </Button>
        </form>
        <p className="m-0 mt-6 border-t border-line pt-5 text-center">
          <Link to="/auth/login" className="font-bold text-link">
            Back to sign in
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Check your email"
      intro="If that email has an account, a code is on its way. It works for 10 minutes."
    >
      <form onSubmit={reset} noValidate>
        <Field
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          error={fields.code}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="At least 10 characters."
          error={fields.new_password}
        />
        <FormError message={error} />
        <Button type="submit" className="mt-5 w-full" disabled={busy || code.length !== 6 || !password}>
          {busy ? 'Saving…' : 'Set new password'}
        </Button>
      </form>
      <p className="m-0 mt-5 text-center">
        <button type="button" onClick={() => setStep('email')} className="bg-transparent p-0 font-bold text-link">
          Use a different email
        </button>
      </p>
    </AuthLayout>
  );
}
