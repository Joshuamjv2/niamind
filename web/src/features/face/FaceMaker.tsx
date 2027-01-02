import { useRef, useState } from 'react';
import { Avatar } from '@/ui';
import {
  BACKGROUNDS,
  FACE_CHOICES,
  HAIR_COLOURS,
  HAIR_NAMES,
  SKIN,
  SKIN_NAMES,
  TOPS,
  WRAPS,
  shuffleFace,
  type ChoicePart,
  type ColourPart,
  type Face,
} from '@/ui/face';

type Tab = 'face' | 'hair' | 'extras' | 'colours';
const TABS: [Tab, string][] = [
  ['face', 'Face'],
  ['hair', 'Hair'],
  ['extras', 'Extras'],
  ['colours', 'Colours'],
];

type Section = { label: string } & ({ part: ChoicePart } | { colour: ColourPart; colours: string[]; names?: string[] });

function sections(tab: Tab, a: Face): Section[] {
  const covered = a.hair === 'wrap' || a.hair === 'hijab';
  if (tab === 'face') {
    return [
      { label: 'Skin', colour: 'skin', colours: SKIN, names: SKIN_NAMES },
      { label: 'Face shape', part: 'face' },
      { label: 'Eyes', part: 'eyes' },
      { label: 'Eyebrows', part: 'brows' },
      { label: 'Mouth', part: 'mouth' },
      { label: 'Cheeks', part: 'cheeks' },
    ];
  }
  if (tab === 'hair') {
    return [
      { label: 'Hair, or what you wear on it', part: 'hair' },
      covered
        ? { label: a.hair === 'hijab' ? 'Hijab colour' : 'Headwrap colour', colour: 'wrap', colours: WRAPS }
        : { label: 'Hair colour', colour: 'hair_colour', colours: HAIR_COLOURS, names: HAIR_NAMES },
    ];
  }
  if (tab === 'extras') {
    return [
      { label: 'Glasses', part: 'glasses' },
      { label: 'Facial hair', part: 'beard' },
      ...(a.hair === 'hijab' ? [] : [{ label: 'Earrings', part: 'earrings' } as Section]),
    ];
  }
  return [
    { label: 'Background', colour: 'bg', colours: BACKGROUNDS },
    { label: 'Your top', colour: 'top', colours: TOPS },
    { label: 'Headwrap or hijab', colour: 'wrap', colours: WRAPS },
  ];
}

/**
 * Make your face: a big live preview, Shuffle, and the parts in four tabs. Every option is shown as your own
 * face with just that one thing changed, so you see the result before you tap. The parent saves it.
 */
export function FaceMaker({ value, onChange }: { value: Face; onChange: (f: Face) => void }) {
  const [tab, setTab] = useState<Tab>('face');
  const [before, setBefore] = useState<Face | null>(null); // what Shuffle replaced, for Undo
  const top = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // A new tab starts at its first option: if you had scrolled down, bring the panel back up under the face.
  const pickTab = (k: Tab) => {
    setTab(k);
    const t = top.current?.getBoundingClientRect(),
      p = panel.current?.getBoundingClientRect();
    if (t && p && p.top < t.bottom) panel.current?.scrollIntoView?.({ block: 'start' });
  };
  const set = (next: Face) => {
    setBefore(null);
    onChange(next);
  };

  return (
    <div className="flex flex-col">
      {/* The face and the tabs stay at the top while the options scroll, so you always see what you are making. */}
      <div ref={top} className="sticky top-0 z-10 bg-cream pb-3 pt-1">
        <section aria-label="Your face" className="flex items-center justify-center gap-5 pb-3">
          <span className="flex-none rounded-full shadow-[4px_4px_0_var(--color-line)]">
            <Avatar a={value} size={128} label="Your drawn face" />
          </span>
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              onClick={() => {
                setBefore(value);
                onChange(shuffleFace());
              }}
              className="nm-press inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-butter px-5 text-[15px] font-bold"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M16 3h5v5M4 20l17-17M21 16v5h-5M15 15l6 6M4 4l5 5" />
              </svg>
              Shuffle
            </button>
            {before ? (
              <button
                type="button"
                onClick={() => {
                  onChange(before);
                  setBefore(null);
                }}
                className="nm-press min-h-11 rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold"
              >
                Undo
              </button>
            ) : null}
          </div>
        </section>

        <div role="tablist" aria-label="Parts of your face" className="grid grid-cols-4 gap-1.5">
          {TABS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`face-tab-${k}`}
              aria-selected={tab === k}
              aria-controls="face-panel"
              onClick={() => pickTab(k)}
              className={[
                'min-h-11 rounded-full border-[1.5px] border-ink text-sm font-bold',
                tab === k ? 'bg-ink text-paper' : 'bg-paper text-ink',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={panel}
        style={{ scrollMarginTop: (top.current?.offsetHeight ?? 200) + 4 }}
        id="face-panel"
        role="tabpanel"
        aria-labelledby={`face-tab-${tab}`}
        className="rounded-[22px] border-[1.5px] border-ink bg-paper px-4 pb-5"
      >
        {sections(tab, value).map((s) => (
          <fieldset key={s.label} className="m-0 border-0 p-0">
            <legend className="m-0 p-0 pb-2.5 pt-4 text-xs font-extrabold uppercase tracking-[.08em] text-muted">
              {s.label}
            </legend>
            {'part' in s ? (
              <div className="grid grid-cols-4 gap-2.5">
                {(FACE_CHOICES[s.part] as readonly (readonly [string, string])[]).map(([id, label]) => {
                  const on = value[s.part] === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ ...value, [s.part]: id })}
                      className={[
                        'flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-2xl px-1 py-2 text-xs font-bold leading-tight',
                        on ? 'border-[3px] border-teal bg-[#F1FAF7]' : 'border-[1.5px] border-line bg-paper',
                      ].join(' ')}
                    >
                      <Avatar a={{ ...value, [s.part]: id }} size={54} />
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-8 gap-1.5">
                {s.colours.map((c, i) => {
                  const on = value[s.colour].toUpperCase() === c.toUpperCase();
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      aria-label={s.names?.[i] ?? `Colour ${i + 1}`}
                      onClick={() => set({ ...value, [s.colour]: c })}
                      className={[
                        'aspect-square min-h-9 w-full rounded-full p-0',
                        on
                          ? 'border-[3px] border-teal shadow-[inset_0_0_0_2px_var(--color-paper)]'
                          : 'border-[1.5px] border-ink',
                      ].join(' ')}
                      style={{ background: c }}
                    />
                  );
                })}
              </div>
            )}
          </fieldset>
        ))}
        <p className="m-0 mt-5 text-[13px] leading-snug text-muted">
          Only a drawing: no photo of you is needed. To change it later, tap your face on your profile.
        </p>
      </div>
    </div>
  );
}
