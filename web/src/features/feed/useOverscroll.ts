import { useEffect, useRef, useState, type RefObject } from 'react';

const PULL = 60; // how far a finger keeps pulling past the edge before it counts
const QUIET_MS = 1500; // once shown, not again straight away

/**
 * Notices when someone keeps scrolling past the top or the end of a list: a wheel or a finger that pushes on
 * after there is nothing more to scroll. Returns which edge, for a moment ('top' | 'end'), then null again.
 */
export function useOverscroll(anchor: RefObject<HTMLElement | null>, { endReachable = true, showMs = 2200 } = {}) {
  const [edge, setEdge] = useState<'top' | 'end' | null>(null);
  const last = useRef(0);
  const endOk = useRef(endReachable);
  endOk.current = endReachable;

  useEffect(() => {
    const box =
      (anchor.current?.closest('.nm-scroll') as HTMLElement | null) ??
      (document.scrollingElement as HTMLElement | null);
    if (!box) return;
    let hide: ReturnType<typeof setTimeout> | undefined;
    let startY: number | null = null;
    const atTop = () => box.scrollTop <= 0;
    const atEnd = () => box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const show = (which: 'top' | 'end') => {
      if (which === 'end' && !endOk.current) return;
      const now = Date.now();
      if (now - last.current < QUIET_MS) return;
      last.current = now;
      setEdge(which);
      clearTimeout(hide);
      hide = setTimeout(() => setEdge(null), showMs);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0 && atTop()) show('top');
      else if (e.deltaY > 0 && atEnd()) show('end');
    };
    const onStart = (e: TouchEvent) => {
      startY = e.touches[0]?.clientY ?? null;
    };
    const onMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (startY === null || y === undefined) return;
      if (y - startY > PULL && atTop()) show('top');
      else if (startY - y > PULL && atEnd()) show('end');
    };
    box.addEventListener('wheel', onWheel, { passive: true });
    box.addEventListener('touchstart', onStart, { passive: true });
    box.addEventListener('touchmove', onMove, { passive: true });
    return () => {
      clearTimeout(hide);
      box.removeEventListener('wheel', onWheel);
      box.removeEventListener('touchstart', onStart);
      box.removeEventListener('touchmove', onMove);
    };
  }, [anchor, showMs]);

  return edge;
}
