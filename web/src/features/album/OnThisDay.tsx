import type { AlbumPhoto } from '@/data/api/album';
import { Photo } from '@/features/media/Photo';
import { dayLabel } from './dates';

/** A photo from this day in an earlier year, at the top of your album. */
export function OnThisDay({ memory, onOpen }: { memory: { item: AlbumPhoto; years: number }; onOpen: () => void }) {
  return (
    <section
      aria-label="On this day"
      className="mt-4 flex items-center gap-4 rounded-3xl border-[1.5px] border-ink bg-butter p-3.5 shadow-[3px_3px_0_var(--color-line)]"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label="Open the photo from this day"
        className="w-[104px] flex-none -rotate-3 bg-paper p-1.5 pb-4 shadow-[0_6px_14px_rgba(27,34,64,.18)]"
      >
        <Photo media={memory.item.photo} ratio="1 / 1" sizes="96px" alt="" frameless rounded="rounded-none" />
      </button>
      <div className="min-w-0">
        <p className="nm-label text-[26px]">
          {memory.years === 1 ? 'a year ago today' : `${memory.years} years ago today`}
        </p>
        <p className="m-0 mt-1.5 text-sm text-muted">
          {dayLabel(memory.item.takenOn)}
          {memory.item.words ? ` · ${memory.item.words}` : ''}
        </p>
        <button
          type="button"
          onClick={onOpen}
          className="mt-2 inline-flex min-h-10 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink"
        >
          Have a look
        </button>
      </div>
    </section>
  );
}
