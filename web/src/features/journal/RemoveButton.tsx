import { CloseIcon } from '@/app/shell/icons';

export function RemoveButton({
  label,
  onClick,
  className,
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={['grid size-11 flex-none place-items-center border-0 bg-transparent text-ink', className]
        .filter(Boolean)
        .join(' ')}
    >
      <CloseIcon />
    </button>
  );
}
