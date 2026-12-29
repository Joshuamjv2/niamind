import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';

/** You've seen what's new in a space: its dot goes at once, and the server remembers, so it stays gone. */
export function useSaw() {
  const qc = useQueryClient();
  return useCallback(
    (id: string) => {
      const off = () =>
        qc.setQueryData<Space[]>(qk.spaces, (all) => all?.map((s) => (s.id === id ? { ...s, fresh: false } : s)));
      off();
      // a list asked for just before may still say it's new. No connection: the dot is back next time, no harm
      api.sawSpaces([id]).then(off, () => undefined);
    },
    [qc],
  );
}

/**
 * All your spaces in one feed: coming across a post from a space means you've seen its newest, as the newest come
 * first. So its dot goes when one is really on the screen, not just because the feed was opened.
 */
export function OnScreen({ watch, seen, children }: { watch: boolean; seen: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const tell = useRef(seen);
  useEffect(() => void (tell.current = seen));
  useEffect(() => {
    if (!watch || !ref.current || typeof IntersectionObserver === 'undefined') return;
    const o = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) tell.current();
      },
      { rootMargin: '-80px 0px' }, // past the bars at the top and bottom
    );
    o.observe(ref.current);
    return () => o.disconnect();
  }, [watch]);
  return <div ref={ref}>{children}</div>;
}
