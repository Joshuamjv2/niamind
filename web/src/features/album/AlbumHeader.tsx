import { Link } from '@tanstack/react-router';
import type { Album } from '@/data/api/album';
import { FaceButton } from '@/ui';
import { BackIcon } from '@/app/shell/icons';

/** The album's title: yours, or a friend's with their face. */
export function AlbumHeader({ who, album }: { who: string; album: Album | undefined }) {
  const mine = album?.mine ?? who === 'me';
  return (
    <header className="flex items-center gap-2 pt-3.5 md:min-h-12">
      <Link
        to="/circle"
        aria-label="Back to your circle"
        className="-ml-2 grid size-11 flex-none place-items-center text-ink"
      >
        <BackIcon />
      </Link>
      {!mine && album ? <FaceButton a={album.owner.avatar} label={album.owner.name} size={36} /> : null}
      <h1 className="m-0 font-display text-2xl font-bold tracking-tight">
        {mine ? 'Your album' : album ? `${album.owner.name}’s album` : 'Album'}
      </h1>
    </header>
  );
}
