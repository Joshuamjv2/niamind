import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { MadeEmoji } from '@/data/api/emojis';
import { spoken } from './text';

/**
 * Emojis people made, in a box you type in. A box holds only letters, so each one is a letter of its own: a blank
 * one from our tiny font (public/nia-gap.woff2, U+E000 to U+E3FF), as wide as a picture. The picture is laid over
 * it, and one backspace takes it out whole. Sending turns it into `:rolex~k3f9a2:` (text.ts, withCodes).
 */
const FIRST = 0xe000;
const ROOM = 1024;
const made: MadeEmoji[] = [];
const GAPS = /[\uE000-\uE3FF]/g;

/** The letter that stands for it. */
export function letterFor(e: MadeEmoji): string {
  let i = made.findIndex((m) => m.code === e.code);
  if (i < 0) i = made.length < ROOM ? made.push(e) - 1 : 0;
  made[i] = e;
  return String.fromCharCode(FIRST + i);
}
/** Every such letter as it's written when sent. One from nowhere (pasted in) is dropped. */
export const lettersToCodes = (text: string) =>
  text.replace(GAPS, (c) => {
    const e = made[c.charCodeAt(0) - FIRST];
    return e ? `:${e.name}~${e.code}:` : '';
  });
const has = (text: string) => text.search(GAPS) >= 0;

const SAME = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'lineHeight',
  'textAlign',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
] as const;

/** How far below the middle of a line its writing stands. */
function onTheLine(font: string): number {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return 0;
  c.font = font;
  const m = c.measureText('x');
  return ((m.fontBoundingBoxAscent ?? 0) - (m.fontBoundingBoxDescent ?? 0)) / 2;
}

type Over = { parent: HTMLElement; frame: CSSProperties; pic: CSSProperties; words: CSSProperties; text: string };

/** The pictures over a box. Render it anywhere with the box and what's in it; it finds its place by itself. */
export function InBox({ box, text }: { box: () => HTMLInputElement | HTMLTextAreaElement | null; text: string }) {
  const [over, setOver] = useState<Over | null>(null);
  const find = useRef(box);
  useLayoutEffect(() => void (find.current = box));
  const on = has(text);
  useLayoutEffect(() => {
    const el = on ? find.current() : null;
    if (!el?.parentElement) {
      setOver(null);
      return;
    }
    const inline = el.style.fontFamily;
    const lay = () => {
      const s = getComputedStyle(el);
      const fz = parseFloat(s.fontSize);
      const lh = parseFloat(s.lineHeight) || fz * 1.4;
      // ruled paper: between the lines, standing on the writing
      const lined = s.backgroundImage.includes('gradient');
      const size = Math.min(fz * 1.42, lh * (lined ? 0.8 : 0.96));
      const gap = size < fz * 1.2 ? 'Nia Gap Lined' : 'Nia Gap';
      const own = s.fontFamily.replace(/^"?Nia Gap(?: Lined)?"?, /, '');
      if (!new RegExp(`^"?${gap}"?,`).test(s.fontFamily)) el.style.fontFamily = `'${gap}', ${own}`;
      const pic: CSSProperties = { width: size, height: size };
      if (lined) pic.top = `calc(50% + ${onTheLine(`${s.fontWeight} ${s.fontSize} ${own}`) - size}px)`;
      else pic.transform = 'translateY(-50%)';
      const words: CSSProperties = Object.fromEntries(SAME.map((k) => [k, s[k]]));
      const one = el instanceof HTMLInputElement;
      const n = (v: string) => parseFloat(v) || 0;
      let [left, top] = [el.offsetLeft + n(s.borderLeftWidth), el.offsetTop + n(s.borderTopWidth)];
      let width = el.clientWidth;
      let height = el.clientHeight;
      if (one) {
        // a one-line box moves its words inside its padding, and browsers disagree on its client size
        left += n(s.paddingLeft);
        width = el.offsetWidth - n(s.borderLeftWidth) - n(s.borderRightWidth) - n(s.paddingLeft) - n(s.paddingRight);
        height = el.offsetHeight - n(s.borderTopWidth) - n(s.borderBottomWidth);
        words.lineHeight = `${height}px`;
        words.padding = 0;
        for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const) delete words[k];
      }
      setOver({
        parent: el.parentElement!,
        text: el.value,
        pic,
        frame: { left, top, width, height },
        words: {
          ...words,
          whiteSpace: one ? 'pre' : 'pre-wrap',
          overflowWrap: one ? 'normal' : 'break-word',
          transform: `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`,
        },
      });
    };
    lay();
    // the box scrolls to keep the cursor in sight just after a letter goes in
    const soon = requestAnimationFrame(lay);
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(lay);
    size?.observe(el);
    el.addEventListener('scroll', lay);
    document.addEventListener('selectionchange', lay);
    void document.fonts?.ready.then(lay);
    return () => {
      el.style.fontFamily = inline;
      cancelAnimationFrame(soon);
      size?.disconnect();
      el.removeEventListener('scroll', lay);
      document.removeEventListener('selectionchange', lay);
    };
  }, [on, text]);
  if (!on || !over) return null;
  return createPortal(
    <div data-in-box className="pointer-events-none absolute z-[1] overflow-hidden" style={over.frame}>
      <div className="box-border w-full text-transparent" style={over.words}>
        {over.text.split(/([\uE000-\uE3FF])/).map((part, i) => {
          const e = part.length === 1 ? made[part.charCodeAt(0) - FIRST] : undefined;
          return e ? (
            <span key={i} className="relative">
              {part}
              <img
                src={e.url}
                alt={spoken(e.name)}
                draggable={false}
                style={over.pic}
                className="absolute left-[0.06em] top-1/2 max-w-none rounded-[22%] object-cover"
              />
            </span>
          ) : (
            part
          );
        })}
      </div>
    </div>,
    over.parent,
  );
}
