import { Link } from '@tanstack/react-router';
import { affirmRepo } from '@/data/device/db';
import { SparkIcon, PauseIcon, PlayIcon } from '@/app/shell/icons';
import { toggleAffirmation, usePlayer } from '@/features/journal/affirmationAudio';
import { useNoteToSelf } from '@/features/journal/noteToSelf';
import { useToast } from '@/ui';
import { HomeCard } from './HomeSection';
import type { FoldProps } from './folds';

const small = 'inline-flex min-h-11 items-center bg-transparent px-1 text-[15px] font-bold underline';

/**
 * The first thing on Home: your note to self. The one you pinned, or Niamind's note for today (a new one each day,
 * never twice in a month). Pin today's to keep it, or write your own.
 */
export function NoteCard({ fold }: { fold: FoldProps }) {
  const say = useToast((s) => s.say);
  const n = useNoteToSelf();
  const playing = usePlayer((s) => s.playingId === n?.note.id);
  if (!n) return <div aria-hidden="true" className="min-h-[148px] rounded-[22px] border-[1.5px] border-ink/15 bg-paper" />;
  const { note, pinned, own } = n;
  const next = () => {
    const i = own.findIndex((a) => a.id === note.id);
    const other = own[(i + 1) % own.length];
    if (other) void affirmRepo.setShown(other.id);
  };

  return (
    <HomeCard label="Note to self" {...fold} className="bg-mustard">
      <p className="m-0 text-[13px] font-bold">{pinned ? 'Your note to self' : 'A note for today'}</p>
      <div className="mt-1.5 flex items-start gap-3">
        <span aria-hidden="true" className="grid size-12 flex-none place-items-center rounded-[14px] border-[1.5px] border-ink bg-paper"><SparkIcon size={30} /></span>
        <p className="m-0 min-w-0 flex-1 font-hand text-[28px] font-semibold leading-[1.05]">{note.text}</p>
      </div>
      {playing ? (
        <div className="nm-pop mt-3 flex items-center gap-2.5">
          <span aria-hidden="true" className="nm-breathe block size-4 flex-none rounded-full bg-ink" />
          <p className="m-0 text-sm font-bold">Saying it slowly.</p>
        </div>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2">
        <button type="button" aria-label={playing ? 'Pause your note to self' : 'Play your note to self'} onClick={() => toggleAffirmation(note)} className="mr-1 grid size-[52px] flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal shadow-[2px_2px_0_var(--color-shadow)]">
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        {pinned ? (
          <>
            {own.length > 1 ? <button type="button" onClick={next} className={small}>Show another</button> : null}
            <Link to="/journal" search={{ tab: 'line' }} className={small}>Change</Link>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={async () => {
                const id = await affirmRepo.add(note.text);
                if (id) await affirmRepo.setShown(id);
                say('Pinned. It stays here until you change it.');
              }}
              className={small}
            >
              Pin it
            </button>
            <Link to="/journal" search={{ tab: 'line' }} className={small}>Write your own</Link>
          </>
        )}
      </div>
    </HomeCard>
  );
}
