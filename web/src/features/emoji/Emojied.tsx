import { useState } from 'react';
import { pieces, spoken } from './text';
import { useEmojiSheet, useMadeOne } from './data';

/** where it sits on the line of words */
const SITS = 'align-[-0.35em]';

/**
 * Words with the emojis people made drawn in. Tapping one opens it, to add it to yours; not where the words are
 * already inside a button (`still`).
 */
export function Emojied({ text, still = false }: { text: string | undefined; still?: boolean }) {
  if (!text?.includes('~')) return text;
  return pieces(text).map((p, i) => (typeof p === 'string' ? p : <One key={i} {...p} still={still} />));
}

function One({ name, code, still }: { name: string; code: string; still: boolean }) {
  const { data: e, isError } = useMadeOne(code);
  const [broken, setBroken] = useState(false);
  const open = useEmojiSheet((s) => s.openMade);
  // its place is held while it comes, so the name never shows first and the words don't move
  if (e === undefined && !isError)
    return <span role="img" aria-label={spoken(name)} className={`nm-made mx-px inline-block size-[1.5em] ${SITS}`} />;
  if (!e || broken) return `:${name}:`; // gone, or it can't be shown
  const img = (
    <EmojiPicture
      url={e.url}
      name={spoken(name)}
      onError={() => setBroken(true)}
      className="nm-made mx-px size-[1.5em] text-transparent"
    />
  );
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

export const EmojiPicture = ({
  url,
  name,
  className = '',
  onError,
}: {
  url: string;
  name: string;
  className?: string;
  onError?: () => void;
}) => (
  <img
    src={url}
    alt={name}
    loading="lazy"
    draggable={false}
    onError={onError}
    className={`inline-block flex-none rounded-[22%] object-cover ${SITS} ${className}`}
  />
);
