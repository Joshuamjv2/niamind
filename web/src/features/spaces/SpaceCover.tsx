import type { PostPhoto } from '@/data/api';
import { Photo } from '@/features/media/Photo';
import { toViewer, usePhotoViewer } from '@/ui';

/** A space's cover photo across the top; tap it to see the whole picture. */
export function SpaceCover({
  cover,
  title,
  ratio = '16 / 7',
  sizes = '(min-width: 640px) 640px, 100vw',
}: {
  cover: PostPhoto;
  title: string;
  ratio?: string;
  sizes?: string;
}) {
  const { open, viewer } = usePhotoViewer(toViewer([cover], () => `${title}, its cover photo`));
  return (
    <>
      <button
        type="button"
        onClick={() => open(0)}
        aria-label={`Open ${title}’s cover photo`}
        className="block w-full bg-transparent p-0"
      >
        <Photo media={cover} ratio={ratio} frameless rounded="rounded-none" sizes={sizes} eager />
      </button>
      {viewer}
    </>
  );
}
