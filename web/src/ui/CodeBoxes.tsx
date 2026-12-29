import { useId, useState } from 'react';

/**
 * Six boxes for six digits. Underneath it's one ordinary field, so pasting, the phone's own code suggestion,
 * deleting and screen readers all work; the boxes only draw what's in it.
 */
export function CodeBoxes({
  value,
  onChange,
  label,
  autoFocus = false,
  wrong = false,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  autoFocus?: boolean;
  wrong?: boolean;
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const at = Math.min(value.length, 5);
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div aria-hidden="true" className="flex gap-[7px]">
        {Array.from({ length: 6 }, (_, i) => (
          <span
            key={i}
            className={[
              'grid h-14 min-w-0 flex-1 place-items-center rounded-[13px] border-[1.5px] bg-cream text-[25px] font-bold text-ink',
              wrong ? 'border-rust-deep' : 'border-ink',
              focused && i === at ? 'shadow-[0_0_0_3px_var(--color-mint)]' : '',
            ].join(' ')}
          >
            {value[i] ?? ''}
          </span>
        ))}
      </div>
      <input
        id={id}
        className="absolute inset-0 size-full cursor-text bg-transparent text-[25px] text-transparent caret-transparent opacity-0"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        aria-invalid={wrong || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // the caret is hidden, so typing and deleting always happen at the end
        onSelect={(e) => {
          const el = e.currentTarget;
          if (el.selectionStart !== el.value.length || el.selectionEnd !== el.value.length)
            el.setSelectionRange(el.value.length, el.value.length);
        }}
      />
    </div>
  );
}
