import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { Button, Check, Field, PasswordField, useToast } from '@/ui';
import { authApi } from '@/data/api/auth';
import { AuthLayout, FormError, TermsLabel } from '../AuthLayout';
import { OAuthButtons } from '../OAuthButtons';
import { Turnstile } from '../Turnstile';
import { describeError, fieldErrors } from '../messages';
import { useAuth } from '../store';

const HANDLE_OK = /^[a-z0-9_]{3,20}$/;
/** The date of the terms people agree to here. Change it when the terms change. */
export const TERMS_VERSION = '2026-12-12';

/** Is this handle free? Asks the server a moment after the person stops typing. */
export function useHandleCheck(handle: string) {
  const [state, setState] = useState<{ checked: string; available: boolean; reason: string | null } | null>(null);
  useEffect(() => {
    const h = handle.trim().toLowerCase();
    if (!HANDLE_OK.test(h)) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      authApi
        .checkHandle(h, ctl.signal)
        .then((r) => setState({ checked: h, available: r.available, reason: r.reason }))
        .catch(() => {});
    }, 400);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [handle]);
  const h = handle.trim().toLowerCase();
  if (h && !HANDLE_OK.test(h)) return { error: 'Use 3 to 20 letters, numbers or underscores.', ok: false };
  if (state && state.checked === h)
    return state.available
      ? { error: undefined, ok: true }
      : { error: state.reason ?? 'That handle is taken.', ok: false };
  return { error: undefined, ok: false };
}

export function SignupScreen() {
  const router = useRouter();
  const accept = useAuth((s) => s.acceptSession);
  const say = useToast((s) => s.say);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const handleState = useHandleCheck(handle);
  const submitting = useRef(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const auth = await authApi.signup({
        email: email.trim(),
        password,
        handle: handle.trim().toLowerCase(),
        display_name: name.trim() || undefined,
        adult_18: true,
        terms_version: TERMS_VERSION,
        turnstile_token: token ?? undefined,
      });
      accept(auth);
      say('Welcome! We emailed you a code to confirm your address (Settings).');
      router.history.push('/welcome');
    } catch (err) {
      const f = fieldErrors(err);
      if (isEmailTaken(err)) f.email = describeError(err);
      setFields(f);
      setError(Object.keys(f).length ? null : describeError(err));
      setToken(null);
      setResetSignal((n) => n + 1);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const ready = adult && terms && email && password && HANDLE_OK.test(handle.trim().toLowerCase());

  return (
    <AuthLayout title="Join Niamind" intro="Free, with no ads and no audience to play to.">
      <OAuthButtons verb="Sign up" />
      <form onSubmit={submit} noValidate>
        <Field
          label="Name (optional)"
          autoComplete="nickname"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fields.display_name}
        />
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
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fields.email}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="At least 10 characters. A few words together works well."
          error={fields.password}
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
        <Button type="submit" className="mt-5 w-full" disabled={busy || !ready}>
          {busy ? 'Creating…' : 'Create account'}
        </Button>
      </form>
      <p className="m-0 mt-6 border-t border-line pt-5 text-center">
        Already have an account?{' '}
        <Link to="/auth/login" className="font-bold text-link">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}

function isEmailTaken(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === 'email_taken';
}
