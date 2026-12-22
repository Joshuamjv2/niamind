import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { pressed?: boolean; children: ReactNode };

export function Chip({ pressed = false, className, type = 'button', children, ...rest }: Props) {
  return (
    <button
      type={type}
      aria-pressed={pressed}
      className={[
        'min-h-10 flex-none whitespace-nowrap rounded-full border-[1.5px] border-ink px-3.5 text-sm font-semibold',
        pressed ? 'bg-mustard' : 'bg-paper',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
}
