import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Link } from '@tanstack/react-router';

const LINES = 6;
/** Hiding a line or two isn't worth a tap: those posts show whole. */
const SPARE = 2;

/** The start of a long text. Measured, not counted: it depends on the writing they picked and the width of the screen. */
export function useShort(on: boolean): { ref: RefObject<HTMLSpanElement | null>; className: string; long: boolean } {
  const ref = useRef<HTMLSpanElement>(null);
  const [tooLong, setTooLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const measure = () => {
      const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
      setTooLong(el.scrollHeight > line * (LINES + SPARE) + 2);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [on]);
  const long = on && tooLong;
  return { ref, className: long ? 'line-clamp-6' : 'block', long };
}

/** The rest is on the post's own page. */
export function ReadMore({ id, onOpen }: { id: string; onOpen?: () => void }) {
  return (
    <Link
      to="/posts/$id"
      params={{ id }}
      onClick={onOpen}
      className="-mb-2 flex min-h-11 w-fit items-center text-[15px] font-bold text-link no-underline"
    >
      Read more
    </Link>
  );
}
