import { useState } from 'react';
import type { ReportGroup } from '@/data/api/admin';
import { usePhotoViewer } from '@/ui/usePhotoViewer';
import { Emojied } from '@/features/emoji/Emojied';
import { VoicePlayer } from '@/features/voice/VoicePlayer';

/** What was reported: its words, sound and pictures. Our own copies, so they're there after it's been deleted. */
export function Reported({ g, short = false }: { g: ReportGroup; short?: boolean }) {
  const pictures = g.pictures ?? [];
  const words = g.kind !== 'person' && !(g.excerpt.startsWith('(a ') && (g.voice || pictures.length));
  return (
    <>
      {words && g.excerpt ? (
        <p
          className={
            short
              ? 'm-0 mt-2 line-clamp-2 text-[15px] [overflow-wrap:anywhere]'
              : 'm-0 mt-2 whitespace-pre-wrap rounded-2xl bg-sand px-3.5 py-2.5 text-[15px] [overflow-wrap:anywhere]'
          }
        >
          <Emojied text={g.excerpt} still />
        </p>
      ) : null}
      {g.voice?.url ? (
        <div className="mt-2">
          <VoicePlayer voice={{ ref: 'reported', secs: g.voice.secs, url: g.voice.url }} />
        </div>
      ) : null}
      {pictures.length ? <Pictures pictures={pictures} /> : null}
    </>
  );
}

/** Blurred until someone chooses to look: it was reported for a reason. */
function Pictures({ pictures }: { pictures: NonNullable<ReportGroup['pictures']> }) {
  const [seen, setSeen] = useState(false);
  const { open, viewer } = usePhotoViewer(
    pictures.map((p, i) => ({ key: p.url, src: p.url, alt: `Reported picture ${i + 1}` })),
  );
  return (
    <>
      <ul aria-label="Pictures" className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
        {pictures.map((p, i) => (
          <li key={p.url}>
            <button
              type="button"
              aria-label={seen ? `Open picture ${i + 1}` : `Show picture ${i + 1}`}
              onClick={() => (seen ? open(i) : setSeen(true))}
              className="relative block size-24 overflow-hidden rounded-2xl border-[1.5px] border-ink bg-sand p-0"
            >
              <img
                src={p.url}
                alt=""
                loading="lazy"
                className={`size-full object-cover ${seen ? '' : 'scale-125 blur-xl'}`}
              />
              {seen ? null : (
                <span className="absolute inset-0 grid place-items-center">
                  <span className="rounded-full border-[1.5px] border-ink bg-paper px-3 py-1 text-[13px] font-bold text-ink">
                    Show
                  </span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {viewer}
    </>
  );
}

/** Gone at once, our copies too. For what nobody should be holding; one more tap to be sure. */
export function WipeButton({
  g,
  className,
  disabled,
  onWipe,
}: {
  g: ReportGroup;
  className: string;
  disabled: boolean;
  onWipe: () => void;
}) {
  const [sure, setSure] = useState(false);
  if (!g.voice && !g.pictures?.length) return null;
  return (
    <button
      type="button"
      className={className + (sure ? ' !bg-rust-deep !text-paper' : ' !text-rust-deep')}
      disabled={disabled}
      onClick={() => (sure ? onWipe() : setSure(true))}
    >
      {sure ? 'Yes, delete for good' : 'Delete for good'}
    </button>
  );
}
