import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & { label: string; children: ReactNode };

/** 44px target, always labelled. */
export function IconButton({ label, className, type = 'button', children, ...rest }: Props) {
  return (
    <button type={type} aria-label={label} className={['grid size-11 place-items-center rounded-full', className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </button>
  );
}
