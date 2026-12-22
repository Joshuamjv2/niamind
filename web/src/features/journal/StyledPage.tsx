import type { CSSProperties } from 'react';
import { isDefaultLook, wordsStyle, type Look } from './look';

const base = (look: Look): CSSProperties => {
  const s = wordsStyle(look);
  return {
    background: s.bg,
    color: s.fg,
    fontFamily: s.fam,
    fontWeight: s.fw,
    fontSize: s.fz,
    textAlign: s.align,
    lineHeight: s.lh,
    padding: s.pad,
  };
};

/** A saved page with its look. */
export function StyledPage({ text, look }: { text: string; look: Look }) {
  return (
    <div
      className="whitespace-pre-wrap rounded-[18px] border-[1.5px] border-ink shadow-[2px_2px_0_var(--color-shadow)] [overflow-wrap:anywhere]"
      style={base(look)}
    >
      {text}
    </div>
  );
}

/** The box you write in. Plain looks use the everyday ruled box; any other look shows right here as you type. */
export function StyledTextarea({ look, ...rest }: { look: Look } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  if (isDefaultLook(look)) return <textarea className="nm-field nm-lined" {...rest} />;
  // no background: a plain box, in the chosen writing
  if (look.bg === 'none') {
    const s = wordsStyle(look);
    return (
      <textarea
        className="nm-field"
        {...rest}
        style={{
          fontFamily: s.fam,
          fontWeight: s.fw,
          fontSize: s.fz,
          textAlign: s.align,
          lineHeight: 1.45,
          minHeight: 150,
        }}
      />
    );
  }
  return (
    <textarea
      {...rest}
      className="block w-full resize-none rounded-[18px] border-[1.5px] border-ink outline-offset-2 placeholder:opacity-60"
      style={{ ...base(look), minHeight: look.size === 'big' ? 220 : 160, backgroundAttachment: 'local' }}
    />
  );
}
