import { pieces, spoken } from './text';
import { useEmojiSheet, useMade } from './data';

/**
 * Words with the emojis people made drawn in. Tapping one opens it, to add it to yours; not where the words are
 * already inside a button (`still`).
 */
export function Emojied({ text, still = false }: { text: string | undefined; still?: boolean }) {
  if (!text?.includes('~')) return text;
  return pieces(text).map((p, i) => (typeof p === 'string' ? p : <One key={i} {...p} still={still} />));
}

function One({ name, code, still }: { name: string; code: string; still: boolean }) {
  const e = useMade(code);
  const open = useEmojiSheet((s) => s.openMade);
  if (!e) return `:${name}:`; // still coming, or gone
  const img = <EmojiPicture url={e.url} name={spoken(name)} className="mx-px size-[1.5em]" />;
  if (still) return img;
  return (
    <button
      type="button"
      aria-label={`The emoji ${spoken(name)}`}
      onClick={() => open(code)}
      className="bg-transparent p-0"
    >
      {img}
    </button>
  );
}

export const EmojiPicture = ({ url, name, className = '' }: { url: string; name: string; className?: string }) => (
  <img
    src={url}
    alt={name}
    loading="lazy"
    draggable={false}
    className={`inline-block flex-none rounded-[22%] object-cover align-[-0.35em] ${className}`}
  />
);
