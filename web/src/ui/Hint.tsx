import { useEffect, useState, type ReactNode } from 'react';
import { CloseIcon } from '@/app/shell/icons';

const KEY = 'niamind.hints.seen';

function seenList(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function markSeen(id: string) {
  try {
    const list = seenList();
    if (!list.includes(id)) localStorage.setItem(KEY, JSON.stringify([...list, id]));
  } catch {
    // storage can be unavailable (private mode); the hint simply shows again next time
  }
}

/** Forget every hint, so they all show once more (Settings uses this). */
export function resetHints() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
}

/**
 * A guiding line that shows the first time you see a screen, then never again.
 * Seeing it once counts, and the small × hides it right away.
 */
export function Hint({ id, children, className = '' }: { id: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(() => !seenList().includes(id));
  useEffect(() => {
    if (open) markSeen(id);
    // only on first show; closing must not re-mark
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);
  if (!open) return null;
  return (
    <div className={['flex items-start gap-1', className].join(' ')}>
      <p className="m-0 min-w-0 flex-1">{children}</p>
      <button
        type="button"
        aria-label="Hide this tip"
        onClick={() => setOpen(false)}
        className="-mr-2 -mt-2 grid size-9 flex-none place-items-center rounded-full bg-transparent text-muted"
      >
        <CloseIcon size={12} />
      </button>
    </div>
  );
}
