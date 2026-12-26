/**
 * One look everywhere you record: the round button from Home's note to self, teal with a microphone, turning
 * orange-red with a stop square while it records.
 */
export function MicButton({
  label,
  recording = false,
  disabled = false,
  small = true,
  onClick,
}: {
  label: string;
  recording?: boolean;
  disabled?: boolean;
  small?: boolean;
  onClick: () => void;
}) {
  const size = small ? 20 : 22;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={recording}
      disabled={disabled}
      className={[
        'grid flex-none place-items-center rounded-full border-[1.5px] border-ink text-white shadow-[2px_2px_0_var(--color-shadow)] disabled:opacity-50 disabled:shadow-none',
        small ? 'size-[46px]' : 'size-[52px]',
        recording ? 'bg-rust' : 'bg-teal',
      ].join(' ')}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        aria-hidden="true"
      >
        {recording ? (
          <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none" />
        ) : (
          <>
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </>
        )}
      </svg>
    </button>
  );
}
