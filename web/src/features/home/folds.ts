import { useCallback, useState } from 'react';
import { useAuth } from '@/features/auth/store';

/** The Home cards you can fold away, and how they start. */
export const FOLD_DEFAULTS = { note: true, journal: true, todo: true, posts: true, friends: true, live: true, spaces: true };
export type Fold = keyof typeof FOLD_DEFAULTS;

export type FoldProps = { open: boolean; onToggle: () => void };

const key = () => `niamind.home.folds.${useAuth.getState().user?.id ?? 'me'}`;

function read(): Record<Fold, boolean> {
  try {
    const saved = JSON.parse(localStorage.getItem(key()) ?? '{}') as Partial<Record<Fold, unknown>>;
    const out = { ...FOLD_DEFAULTS };
    for (const k of Object.keys(out) as Fold[]) if (typeof saved[k] === 'boolean') out[k] = saved[k];
    return out;
  } catch {
    return { ...FOLD_DEFAULTS };
  }
}

/** Which Home cards are open. Kept on this device, so a screen you tidied stays tidy next time. */
export function useFolds(): [Record<Fold, boolean>, (k: Fold) => void] {
  const [open, setOpen] = useState(read);
  const toggle = useCallback((k: Fold) => {
    setOpen((o) => {
      const next = { ...o, [k]: !o[k] };
      try {
        localStorage.setItem(key(), JSON.stringify(next));
      } catch {
        /* storage off: it still works for this visit */
      }
      return next;
    });
  }, []);
  return [open, toggle];
}
