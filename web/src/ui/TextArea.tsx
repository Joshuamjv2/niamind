import type { TextareaHTMLAttributes } from 'react';

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; max?: number; value: string };

export function TextArea({ label, max, value, className, ...rest }: Props) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <textarea value={value} maxLength={max} aria-label={label} className={['w-full rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-base', className].filter(Boolean).join(' ')} {...rest} />
      {max ? <span className="mt-1 block text-right text-xs font-semibold text-muted">{value.length} / {max}</span> : null}
    </label>
  );
}
