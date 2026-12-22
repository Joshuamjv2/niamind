import { Button, Chip } from '@/ui';
import { DEFAULT_LOOK, FONTS, MOODS, SWATCHES, surprise, type Look } from './look';

const row = 'flex flex-wrap items-center gap-2';
const heading = 'nm-muted m-0 mb-1.5 mt-3 text-[13px] font-bold';

/** Paper or colour, handwriting, size, alignment and a mood. Changes show in the box straight away. */
export function LookPicker({ look, onChange }: { look: Look; onChange: (l: Look) => void }) {
  const set = (p: Partial<Look>) => onChange({ ...look, ...p });
  return (
    <div className="nm-pop mt-3 rounded-2xl border-[1.5px] border-ink bg-paper px-3.5 pb-3.5 pt-1">
      <p className={heading}>Background</p>
      <div className={row}>
        {SWATCHES.map((s) => (
          <button
            key={s.c}
            type="button"
            aria-label={s.name}
            aria-pressed={look.bg === s.c}
            onClick={() => set({ bg: s.c })}
            className="size-11 flex-none rounded-full"
            style={{
              background:
                s.c === 'none'
                  ? 'linear-gradient(135deg, transparent 46%, var(--color-rust) 46%, var(--color-rust) 54%, transparent 54%), var(--color-paper)'
                  : s.c === 'paper'
                    ? 'repeating-linear-gradient(to bottom,#FFFBF1 0,#FFFBF1 7px,rgba(31,138,125,.35) 7px,rgba(31,138,125,.35) 8px)'
                    : s.c,
              border:
                look.bg === s.c
                  ? '3px solid var(--color-ink)'
                  : '2px solid color-mix(in srgb, var(--color-ink) 30%, transparent)',
            }}
          />
        ))}
      </div>
      <p className={heading}>Writing</p>
      <div className={row}>
        {FONTS.map((f) => (
          <Chip
            key={f.k}
            pressed={look.font === f.k}
            className="min-h-11 text-[15px]"
            onClick={() => set({ font: f.k })}
          >
            {f.label}
          </Chip>
        ))}
      </div>
      <p className={heading}>Size and place</p>
      <div className={row}>
        <Chip pressed={look.size === 'big'} className="min-h-11 text-[15px]" onClick={() => set({ size: 'big' })}>
          Big
        </Chip>
        <Chip pressed={look.size === 'small'} className="min-h-11 text-[15px]" onClick={() => set({ size: 'small' })}>
          Small
        </Chip>
        <Chip
          pressed={look.align === 'center'}
          className="min-h-11 text-[15px]"
          onClick={() => set({ align: 'center' })}
        >
          Centre
        </Chip>
        <Chip pressed={look.align === 'left'} className="min-h-11 text-[15px]" onClick={() => set({ align: 'left' })}>
          Left
        </Chip>
      </div>
      <p className={heading}>How are you feeling? (optional)</p>
      <div className={row}>
        {MOODS.map((m) => (
          <Chip
            key={m}
            pressed={look.mood === m}
            className="min-h-11 text-[15px]"
            onClick={() => set({ mood: look.mood === m ? undefined : m })}
          >
            {m}
          </Chip>
        ))}
      </div>
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <Button variant="secondary" onClick={() => onChange({ ...surprise(), mood: look.mood })}>
          Surprise me
        </Button>
        <Button variant="secondary" onClick={() => onChange({ ...DEFAULT_LOOK })}>
          Plain page
        </Button>
      </div>
    </div>
  );
}
