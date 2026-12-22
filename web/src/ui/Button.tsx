import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'quiet';
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; children: ReactNode };

const base =
  'nm-press inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-bold disabled:cursor-default disabled:shadow-none';
// can't be pressed yet: plainly "not yet" (sand, dashed edge), never a faded copy that looks broken
const notYet = ' disabled:border-dashed disabled:border-muted disabled:bg-sand disabled:text-muted';
const variants: Record<Variant, string> = {
  primary: 'border-[1.5px] border-ink bg-teal text-white shadow-[2px_2px_0_var(--color-shadow)]' + notYet,
  secondary: 'border-[1.5px] border-ink bg-paper text-ink shadow-[2px_2px_0_var(--color-shadow)]' + notYet,
  quiet: 'bg-transparent text-muted px-3 disabled:opacity-50',
};

export function Button({ variant = 'primary', className, type = 'button', ...rest }: Props) {
  return <button type={type} className={[base, variants[variant], className].filter(Boolean).join(' ')} {...rest} />;
}
