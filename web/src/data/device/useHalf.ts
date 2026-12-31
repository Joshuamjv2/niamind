import { useEffect, useRef } from 'react';
import { useAuth } from '@/features/auth/store';
import { half } from './half';

/** Keeps `v` under `kind` as it's written, and lets go of it once it's empty again. Returns: it's sent, let go. */
export function useHalf<T>(kind: string, v: T, empty: boolean, off = false): () => void {
  const user = useAuth((s) => s.user?.id);
  const had = useRef<string | null>(null);
  const sent = useRef(false);
  const now = JSON.stringify(v);
  useEffect(() => {
    if (off || sent.current) return;
    if (had.current && had.current !== kind) half.drop(user, had.current); // the same letter, now to someone else
    if (!empty) {
      half.put(user, kind, JSON.parse(now) as T);
      had.current = kind;
    } else if (had.current) {
      half.drop(user, had.current);
      had.current = null;
    }
  }, [user, kind, now, empty, off]);
  return () => {
    sent.current = true;
    half.drop(user, kind);
  };
}
