import type { PostPhoto } from '@/data/api';
import { Photo } from '@/features/media/Photo';

/** A space's photos as a strip you swipe along. Shown on the space and before anyone joins. */
export function SpacePhotos({ photos, title, className = '' }: { photos: PostPhoto[]; title: string; className?: string }) {
  if (!photos.length) return null;
  return (
    <ul aria-label={`Photos of ${title}`} className={['nm-scroll -mx-1 m-0 flex list-none snap-x snap-mandatory gap-2.5 overflow-x-auto px-1 pb-1', className].join(' ')}>
      {photos.map((p, i) => (
        <li key={p.id} className={['flex-none snap-start', photos.length === 1 ? 'w-full' : 'w-[72%] sm:w-[46%]'].join(' ')}>
          <Photo media={p} alt={p.alt_text ?? `${title}, photo ${i + 1} of ${photos.length}`} ratio="4 / 3" rounded="rounded-[18px]" sizes="(min-width: 640px) 300px, 72vw" eager={i < 2} />
        </li>
      ))}
    </ul>
  );
}
