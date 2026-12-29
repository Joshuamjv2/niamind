import type { EmojiLibrary } from '@/data/api/emojis';

/**
 * Emojis people made, in text. Sent and kept as `:rolex~k3f9a2:` (the code finds the picture); while you type it's
 * just `:rolex:`. The same shape as the server's emojis/words.py.
 */
export const TOKEN = /:([^\s:~]{1,24})~([a-z0-9]{6}):/g;
const TYPED = /:([^\s:~]{1,24}):/g;

export type Piece = string | { name: string; code: string };

/** The text cut into plain stretches and emojis. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ name: m[1]!, code: m[2]! });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** The emojis in it, each once. */
export const madeIn = (text: string) =>
  pieces(text).filter(
    (p, i, all) => typeof p !== 'string' && all.findIndex((x) => typeof x !== 'string' && x.code === p.code) === i,
  ) as Exclude<Piece, string>[];

/** Without the codes, for where pictures can't show (your notebook, a label). */
export const plainEmojis = (text: string) => text.replace(TOKEN, ':$1:');

/** What you typed, ready to send: :rolex: becomes yours from your library, and your names for usual ones the emoji. */
export function withCodes(text: string, lib: EmojiLibrary | undefined): string {
  if (!lib) return text;
  return text.replace(TYPED, (typed, name: string) => {
    const n = name.toLowerCase();
    const made = lib.emojis.find((e) => e.name === n);
    if (made) return `:${made.name}~${made.code}:`;
    return Object.entries(lib.names).find(([, own]) => own === n)?.[0] ?? typed;
  });
}

/** mamas-tea reads as "mamas tea" */
export const spoken = (name: string) => name.replaceAll('-', ' ');

/** Letters and digits with single dashes, as the server keeps them. */
export const tidyName = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24)
    .replace(/-$/, '');

/** Put something where the cursor is, as if it was typed (so the box's own onChange hears it). */
export function typeInto(box: HTMLInputElement | HTMLTextAreaElement | null, what: string) {
  if (!box) return;
  const a = box.selectionStart ?? box.value.length;
  const b = box.selectionEnd ?? a;
  const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!;
  set.call(box, box.value.slice(0, a) + what + box.value.slice(b));
  box.dispatchEvent(new Event('input', { bubbles: true }));
  const end = a + what.length;
  // no focus(): on a phone that would bring the keyboard up over the emojis
  box.setSelectionRange(end, end);
  // nor does the box move along by itself when you're not in it
  if (end === box.value.length) box.scrollTo?.(box.scrollWidth, box.scrollHeight);
}
