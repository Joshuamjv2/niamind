import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Link } from '@tanstack/react-router';

/** How many lines a long text shows, and the class that stops it there. */
const STOP = { 3: 'line-clamp-3', 4: 'line-clamp-4', 6: 'line-clamp-6' } as const;
export type Lines = keyof typeof STOP;

/** Hiding a line or two isn't worth a tap: those posts show whole. */
const spare = (lines: number) => (lines > 3 ? 2 : 1);

/** Runs now, and again whenever the element changes size (a turned phone, a wider window, the writing loading in). */
function useMeasured<T extends HTMLElement>(on: boolean, measure: (el: T) => void) {
  const ref = useRef<T>(null);
  const latest = useRef(measure);
  useLayoutEffect(() => {
    latest.current = measure;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const go = () => latest.current(el);
    go();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(go);
    watch.observe(el);
    return () => watch.disconnect();
  }, [on]);
  return ref;
}

const lineOf = (el: Element) => parseFloat(getComputedStyle(el).lineHeight) || 24;

type Short = { ref: RefObject<HTMLSpanElement | null>; className: string; long: boolean };

/** The start of a long text. Measured, not counted: it depends on the writing they picked and the width of the screen. */
export function useShort(on: boolean, lines: Lines): Short {
  const [tooLong, setTooLong] = useState(false);
  const ref = useMeasured<HTMLSpanElement>(on, (el) =>
    setTooLong(el.scrollHeight > lineOf(el) * (lines + spare(lines)) + 2),
  );
  const long = on && tooLong;
  return { ref, className: long ? STOP[lines] : 'block', long };
}

/** The start of a long list, by how tall it is, ending after a whole item. */
export function useShortList(on: boolean): { ref: RefObject<HTMLUListElement | null>; height?: number } {
  const [height, setHeight] = useState(0);
  const ref = useMeasured<HTMLUListElement>(on, (el) => {
    const line = lineOf(el);
    const top = el.getBoundingClientRect().top;
    const ends = [...el.children].map((li) => li.getBoundingClientRect().bottom - top);
    if ((ends.at(-1) ?? 0) <= line * 9 + 2) return setHeight(0);
    setHeight(Math.ceil(ends.filter((e) => e <= line * 7 + 2).at(-1) ?? ends[0]!));
  });
  return on && height ? { ref, height } : { ref };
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
