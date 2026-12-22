import { useId, useState, type FocusEvent, type InputHTMLAttributes, type ReactNode } from 'react';

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string };

const input =
  'min-h-12 w-full rounded-2xl border-[1.5px] border-ink bg-paper px-4 text-base placeholder:text-muted aria-[invalid=true]:border-rust';

/**
 * The name of the field sits inside the box as its placeholder; the label is still there for screen readers.
 * A hint shows only while you're in the field or it has something in it; an error always shows.
 */
function useNote({ value, onFocus, onBlur }: Pick<Props, 'value' | 'onFocus' | 'onBlur'>) {
  const [focused, setFocused] = useState(false);
  return {
    showHint: focused || (value !== undefined && String(value) !== ''),
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      setFocused(true);
      onFocus?.(e);
    },
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      setFocused(false);
      onBlur?.(e);
    },
  };
}

function Note({ id, error, hint, show }: { id: string; error?: string; hint?: string; show: boolean }) {
  if (error)
    return (
      <p id={id} role="alert" className="m-0 mt-1 text-sm font-semibold text-rust">
        {error}
      </p>
    );
  if (hint && show)
    return (
      <p id={id} className="m-0 mt-1 text-sm text-muted">
        {hint}
      </p>
    );
  return null;
}

/** A text input named by its placeholder, with a hint and an error that screen readers announce. */
export function Field({
  label,
  error,
  hint,
  id,
  className,
  placeholder: _placeholder,
  onFocus,
  onBlur,
  ...rest
}: Props) {
  const auto = useId();
  const fid = id ?? auto;
  const note = `${fid}-note`;
  const focus = useNote({ value: rest.value, onFocus, onBlur });
  return (
    <div className="mt-3">
      <label htmlFor={fid} className="sr-only">
        {label}
      </label>
      <input
        id={fid}
        placeholder={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || (hint && focus.showHint) ? note : undefined}
        className={[input, className].filter(Boolean).join(' ')}
        {...rest}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
      />
      <Note id={note} error={error} hint={hint} show={focus.showHint} />
    </div>
  );
}

/** Password field with a show/hide button (typing a long passphrase on a phone is easier when you can see it). */
export function PasswordField({ label, error, hint, id, placeholder: _placeholder, onFocus, onBlur, ...rest }: Props) {
  const auto = useId();
  const fid = id ?? auto;
  const [shown, setShown] = useState(false);
  const note = `${fid}-note`;
  const focus = useNote({ value: rest.value, onFocus, onBlur });
  return (
    <div className="mt-3">
      <label htmlFor={fid} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <input
          id={fid}
          type={shown ? 'text' : 'password'}
          placeholder={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || (hint && focus.showHint) ? note : undefined}
          className={`${input} pr-20`}
          {...rest}
          onFocus={focus.onFocus}
          onBlur={focus.onBlur}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-pressed={shown}
          className="absolute right-1 top-1 min-h-10 rounded-xl px-3 text-sm font-bold text-link"
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
      <Note id={note} error={error} hint={hint} show={focus.showHint} />
    </div>
  );
}

type CheckProps = InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; error?: string };

export function Check({ label, error, className, ...rest }: CheckProps) {
  return (
    <div className="mt-3">
      <label className="flex min-h-11 items-start gap-3 text-[15px]">
        <input
          type="checkbox"
          className={['mt-0.5 size-6 flex-none accent-teal', className].filter(Boolean).join(' ')}
          {...rest}
        />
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
