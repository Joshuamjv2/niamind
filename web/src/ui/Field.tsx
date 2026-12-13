import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string };

const input = 'min-h-12 w-full rounded-2xl border-[1.5px] border-ink bg-paper px-4 text-base placeholder:text-muted/70 aria-[invalid=true]:border-rust';

/** A labelled text input with a hint and an error that screen readers announce. */
export function Field({ label, error, hint, id, className, ...rest }: Props) {
  const auto = useId();
  const fid = id ?? auto;
  const note = `${fid}-note`;
  return (
    <div className="mt-4">
      <label htmlFor={fid} className="mb-1 block text-[15px] font-bold">
        {label}
      </label>
      <input id={fid} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? note : undefined} className={[input, className].filter(Boolean).join(' ')} {...rest} />
      {error ? (
        <p id={note} role="alert" className="m-0 mt-1 text-sm font-semibold text-rust">
          {error}
        </p>
      ) : hint ? (
        <p id={note} className="m-0 mt-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Password field with a show/hide button (typing a long passphrase on a phone is easier when you can see it). */
export function PasswordField({ label, error, hint, id, ...rest }: Props) {
  const auto = useId();
  const fid = id ?? auto;
  const [shown, setShown] = useState(false);
  const note = `${fid}-note`;
  return (
    <div className="mt-4">
      <label htmlFor={fid} className="mb-1 block text-[15px] font-bold">
        {label}
      </label>
      <div className="relative">
        <input id={fid} type={shown ? 'text' : 'password'} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? note : undefined} className={`${input} pr-20`} {...rest} />
        <button type="button" onClick={() => setShown((s) => !s)} aria-pressed={shown} className="absolute right-1 top-1 min-h-10 rounded-xl px-3 text-sm font-bold text-link">
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
      {error ? (
        <p id={note} role="alert" className="m-0 mt-1 text-sm font-semibold text-rust">
          {error}
        </p>
      ) : hint ? (
        <p id={note} className="m-0 mt-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type CheckProps = InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; error?: string };

export function Check({ label, error, className, ...rest }: CheckProps) {
  return (
    <div className="mt-4">
      <label className="flex min-h-11 items-start gap-3 text-[15px]">
        <input type="checkbox" className={['mt-0.5 size-6 flex-none accent-teal', className].filter(Boolean).join(' ')} {...rest} />
        <span>{label}</span>
      </label>
      {error ? (
        <p role="alert" className="m-0 text-sm font-semibold text-rust">
          {error}
        </p>
      ) : null}
    </div>
  );
}
