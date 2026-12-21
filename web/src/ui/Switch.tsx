/** An on/off switch with its words beside it. The whole row is the button. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-12 w-full items-center gap-3 bg-transparent px-1 text-left text-[16px] font-bold text-ink disabled:opacity-60"
    >
      <span className="flex-1">{label}</span>
      <span aria-hidden="true" className={['relative h-7 w-12 flex-none rounded-full border-[1.5px] border-ink transition-colors', on ? 'bg-teal' : 'bg-cream'].join(' ')}>
        <span className={['absolute top-[3px] size-[19px] rounded-full border-[1.5px] border-ink bg-paper transition-[left]', on ? 'left-[23px]' : 'left-[3px]'].join(' ')} />
      </span>
    </button>
  );
}
