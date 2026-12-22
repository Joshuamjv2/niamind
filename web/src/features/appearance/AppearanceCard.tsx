import { FONTS, THEMES } from './themes';
import { useAppearance } from './appearance';

/** Look and feel: pick a theme and a font set. Changes apply straight away and stay on this device. */
export function AppearanceCard() {
  const { theme, font, set, reset } = useAppearance();
  return (
    <section aria-labelledby="look-title" className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper p-4">
      <h2 id="look-title" className="m-0 font-display text-[20px] font-bold tracking-tight">
        Look and feel
      </h2>
      <p className="nm-muted m-0 mt-1 text-sm">Make Niamind feel like yours. Saved on this device.</p>

      <fieldset className="m-0 mt-4 border-0 p-0">
        <legend className="mb-2 p-0 text-[13px] font-bold text-muted">Theme</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {THEMES.map((t) => {
            const on = theme === t.id;
            const c = t.tokens;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ theme: t.id })}
                className="relative overflow-hidden rounded-2xl border-2 p-0 text-left transition-transform active:translate-x-px active:translate-y-px"
                style={{
                  background: c.cream,
                  borderColor: c.ink,
                  color: c.ink,
                  boxShadow: on ? `0 0 0 3px ${c.cream}, 0 0 0 6px ${c.teal}` : `3px 3px 0 ${c.shadow}`,
                }}
              >
                <span aria-hidden="true" className="flex gap-1.5 px-3 pt-3">
                  {[c.mustard, c.teal, c.peach, c.rust].map((x) => (
                    <span
                      key={x}
                      className="size-4 rounded-full border-2"
                      style={{ background: x, borderColor: c.ink }}
                    />
                  ))}
                </span>
                <span
                  className="mx-3 mt-2.5 block rounded-lg border-2 px-2 py-1.5 text-xs font-bold"
                  style={{ background: c.paper, borderColor: c.ink }}
                  aria-hidden="true"
                >
                  Aa · a quiet day
                </span>
                <span className="block px-3 pb-3 pt-2">
                  <span className="block text-[15px] font-bold">{t.name}</span>
                  <span className="block text-xs" style={{ color: c.muted }}>
                    {t.blurb}
                  </span>
                </span>
                {on ? (
                  <span
                    className="absolute right-2 top-2 rounded-full px-2 text-[11px] font-bold"
                    style={{ background: c.teal, color: '#fff' }}
                  >
                    On
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 p-0 text-[13px] font-bold text-muted">Fonts</legend>
        <div className="grid gap-2.5">
          {FONTS.map((f) => {
            const on = font === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ font: f.id })}
                className={[
                  'flex min-h-16 items-center gap-3 rounded-2xl border-[1.5px] border-ink px-3.5 py-2.5 text-left text-ink',
                  on ? 'bg-mustard shadow-[2px_2px_0_var(--color-shadow)]' : 'bg-cream',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className="w-12 flex-none text-center text-[28px] font-bold leading-none"
                  style={{ fontFamily: f.display }}
                >
                  Aa
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold" style={{ fontFamily: f.body }}>
                    {f.name}
                  </span>
                  <span className="block text-[13px]" style={{ fontFamily: f.body }}>
                    {f.blurb}
                  </span>
                </span>
                <span aria-hidden="true" className="flex-none text-2xl" style={{ fontFamily: f.hand }}>
                  hello
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <button
        type="button"
        onClick={reset}
        className="mt-4 min-h-11 bg-transparent p-0 text-sm font-bold text-link underline"
      >
        Back to the Niamind look
      </button>
    </section>
  );
}
