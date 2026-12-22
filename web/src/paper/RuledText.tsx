import type { ReactNode } from 'react';

/** Text on ruled lines. Must sit inside <Paper>. `bare` removes the lines (for scraps). */
export function RuledText({
  children,
  bare = false,
  className,
}: {
  children: ReactNode;
  bare?: boolean;
  className?: string;
}) {
  return (
    <p className={['np-ruled np-ink', className].filter(Boolean).join(' ')} data-bare={bare}>
      {children}
    </p>
  );
}
