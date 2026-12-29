import type { PostPhoto } from '@/data/api';
import { Photo } from '@/features/media/Photo';
import { toViewer, usePhotoViewer } from '@/ui';

/** A space's photos as a strip you swipe along. Shown on the space and before anyone joins. */
export function SpacePhotos({
  photos,
  title,
  className = '',
}: {
  photos: PostPhoto[];
  title: string;
  className?: string;
}) {
  const { open, viewer } = usePhotoViewer(toViewer(photos, (i) => `${title}, photo ${i + 1} of ${photos.length}`));
  if (!photos.length) return null;
  return (
    <>
      <ul
        aria-label={`Photos of ${title}`}
        className={[
          'nm-scroll -mx-1 m-0 flex list-none snap-x snap-mandatory gap-2.5 overflow-x-auto px-1 pb-1',
          className,
        ].join(' ')}
      >
        {photos.map((p, i) => (
          <li key={p.id} className="w-[104px] flex-none snap-start sm:w-[120px]">
            <button
              type="button"
              onClick={() => open(i)}
              aria-label={`Open ${title}, photo ${i + 1} of ${photos.length}`}
              className="block w-full bg-transparent p-0"
            >
              <Photo media={p} alt="" ratio="1 / 1" rounded="rounded-[18px]" sizes="120px" eager={i < 4} />
            </button>
          </li>
        ))}
      </ul>
      {viewer}
    </>
  );
}
