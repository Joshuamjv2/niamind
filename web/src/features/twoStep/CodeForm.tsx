import { useState, type FormEvent } from 'react';
import { Button, CodeBoxes, Dots } from '@/ui';
import { describeError } from '@/features/auth/messages';

/**
 * The 6 digits from the app, or a backup code when a phone is lost.
 * `trust`: offers "Don't ask here for 30 days". `backup`: offers a backup code instead.
 */
export function CodeForm({
  button,
  onCode,
  trust = false,
  backup = false,
}: {
  button: string;
  onCode: (code: string, trust: boolean) => Promise<void>;
  trust?: boolean;
  backup?: boolean;
}) {
  const [code, setCode] = useState('');
  const [lost, setLost] = useState(false);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = lost ? code.replace(/[\s-]/g, '').length === 8 : code.length === 6;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      await onCode(code.trim(), trust && keep);
    } catch (err) {
      setError(describeError(err));
      if (!lost) setCode('');
    } finally {
      setBusy(false);
    }
  };
  const swap = () => {
    setLost(!lost);
    setCode('');
    setError(null);
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      {lost ? (
        <input
          className="nm-field font-mono"
          aria-label="Backup code"
          placeholder="xxxx-xxxx"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      ) : (
        <CodeBoxes
          label="The 6 digits from your app"
          value={code}
          onChange={(v) => {
            setCode(v);
            setError(null);
          }}
          autoFocus
          wrong={!!error}
        />
      )}
      {error ? (
        <p role="alert" className="m-0 mt-3 text-[15px] font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
      {trust ? (
        <label className="mt-3 flex min-h-11 items-center gap-3 text-[15px] font-bold">
          <input
            type="checkbox"
            className="size-5 flex-none accent-teal"
            checked={keep}
            onChange={(e) => setKeep(e.target.checked)}
          />
          Don’t ask here for 30 days
        </label>
      ) : null}
      <Button type="submit" className="mt-4 w-full" disabled={busy || !ready}>
        {busy ? <Dots /> : button}
      </Button>
      {backup ? (
        <button
          type="button"
          onClick={swap}
          className="mt-2 min-h-11 w-full bg-transparent p-0 text-[15px] font-bold text-link"
        >
          {lost ? 'Use my app instead' : 'I lost my phone'}
        </button>
      ) : null}
    </form>
  );
}
