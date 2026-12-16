import { useRef, type PointerEvent as ReactPointerEvent } from 'react';

const HOLD_MS = 450;

/**
 * Press and hold (or right-click, on a computer) for quick options. A normal tap still does its own thing:
 * the click right after a long press is swallowed so it doesn't also open what was held.
 */
export function useLongPress(onLong: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        fired.current = true;
        navigator.vibrate?.(10);
        onLong();
      }, HOLD_MS);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      // scrolling, not holding
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      cancel();
      fired.current = true;
      onLong();
    },
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (fired.current) {
        e.preventDefault();
        e.stopPropagation();
        fired.current = false;
      }
    },
    // iOS: no text-selection callout while holding
    style: { WebkitTouchCallout: 'none' as const, userSelect: 'none' as const },
  };
}
