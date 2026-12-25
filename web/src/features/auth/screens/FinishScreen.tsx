import { Splash } from '@/ui/Logo';
import { useState, type FormEvent } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Check, Field } from '@/ui';
import { authApi } from '@/data/api/auth';
import { AuthLayout, FormError, TermsLabel } from '../AuthLayout';
import { TERMS_VERSION } from './SignupScreen';
import { Turnstile } from '../Turnstile';
import { describeError, fieldErrors } from '../messages';
import { useAuth } from '../store';
import { useHandleCheck } from './SignupScreen';

/** New to Niamind and arriving from Google/Apple: choose a handle and confirm 18+ and the terms. */
export function FinishScreen() {
  const router = useRouter();
  const accept = useAuth((s) => s.acceptSession);
  const pending = useQuery({
    queryKey: ['oauth-pending'],
    queryFn: authApi.oauthPending,
    retry: false,
    staleTime: Infinity,
  });
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const handleState = useHandleCheck(handle);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const auth = await authApi.oauthComplete({
        handle: handle.trim().toLowerCase(),
        display_name: name.trim() || undefined,
        adult_18: true,
        terms_version: TERMS_VERSION,
        turnstile_token: token ?? undefined,
      });
      accept(auth);
      router.history.push('/welcome');
    } catch (err) {
      const f = fieldErrors(err);
      setFields(f);
      setError(Object.keys(f).length ? null : describeError(err));
      setToken(null);
      setResetSignal((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  if (pending.isPending) return <Splash label="Signing you in" />;
  if (pending.isError) {
    return (
      <AuthLayout title="That took too long">
        <p className="m-0 mt-2">Your sign-in window closed. Please start again.</p>
        <Link to="/auth/login" className="mt-5 block">
          <Button className="w-full">Back to sign in</Button>
        </Link>
      </AuthLayout>
    );
  }

  const provider = pending.data.provider === 'apple' ? 'Apple' : 'Google';
  return (
    <AuthLayout
      title="Almost there"
      intro={`You are joining with ${provider} as ${pending.data.email}. Pick a handle and you are in.`}
    >
      <form onSubmit={submit} noValidate>
        <Field
          label="Handle"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={20}
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          hint={handleState.ok ? 'Nice, that one is free.' : '3 to 20 letters, numbers or underscores.'}
          error={fields.handle ?? handleState.error}
        />
        <Field
          label="Name (optional)"
          autoComplete="nickname"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fields.display_name}
        />
        <Check
          label="I am 18 or older."
          checked={adult}
          onChange={(e) => setAdult(e.target.checked)}
          error={fields.adult_18}
        />
        <Check label={<TermsLabel />} checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <Turnstile onToken={setToken} resetSignal={resetSignal} />
        <FormError message={error} />
        <Button type="submit" className="mt-5 w-full" disabled={busy || !adult || !terms || !handle}>
          {busy ? 'Creating…' : 'Create my account'}
        </Button>
      </form>
    </AuthLayout>
  );
}
