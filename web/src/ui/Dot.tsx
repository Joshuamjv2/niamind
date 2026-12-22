/** The only notification affordance in Niamind: a dot, never a number. */
export function Dot({ label = 'New' }: { label?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-block size-2.5 rounded-full border-[1.5px] border-ink bg-rust"
    />
  );
}
