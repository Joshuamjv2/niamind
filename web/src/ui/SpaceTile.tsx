import { textOn } from './contrast';

export function SpaceTile({
  initial,
  colour,
  size = 40,
  round = false,
}: {
  initial: string;
  colour: string;
  size?: number;
  round?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={[
        'grid flex-none place-items-center border-[1.5px] border-ink font-display font-bold',
        round ? 'rounded-full' : 'rounded-xl',
      ].join(' ')}
      style={{ width: size, height: size, background: colour, color: textOn(colour).ink, fontSize: size * 0.45 }}
    >
      {initial}
    </span>
  );
}
