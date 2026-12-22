/** An on/off switch with its words beside it. The whole row is the button. */
export function Switch({
  on,
  onChange,
  label,
  sub,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  sub?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-12 w-full items-center gap-3 bg-transparent px-1 text-left text-[16px] font-bold text-ink disabled:opacity-60"
    >
      <span className="min-w-0 flex-1 leading-snug">
        {label}
        {sub ? <span className="block text-[14px] font-medium text-muted">{sub}</span> : null}
      </span>
      <span
        aria-hidden="true"
        className={[
          'relative h-7 w-12 flex-none rounded-full border-[1.5px] border-ink transition-colors',
          on ? 'bg-teal' : 'bg-cream',
        ].join(' ')}
      >
        <span
          className={[
            'absolute top-[3px] size-[19px] rounded-full border-[1.5px] border-ink bg-paper transition-[left]',
            on ? 'left-[23px]' : 'left-[3px]',
          ].join(' ')}
        />
      </span>
    </button>
  );
}
