import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { albumApi, albumKey } from '@/data/api/album';
import { Avatar } from '@/ui';
import { BackIcon } from '@/app/shell/icons';
import { AlbumScreen } from './AlbumScreen';

/** Your profile as a friend sees it: your face, name and handle, and only the photos you've shared. */
export function ProfilePreview() {
  const { data } = useQuery({ queryKey: albumKey('me'), queryFn: () => albumApi.get('me') });
  const me = data?.owner;
  return (
    <div>
      <header className="flex items-center gap-2 pt-3.5 md:min-h-12">
        <Link to="/journal" search={{ tab: 'album' }} aria-label="Back to your album" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Your profile</h1>
      </header>
      <p role="note" className="m-0 mt-2 rounded-2xl border-[1.5px] border-ink bg-butter px-3.5 py-2.5 text-[15px] font-bold">This is how your friends see you. People who aren’t your friends see only your face, name and the spaces you share.</p>
      {me ? (
        <div className="mt-4 flex items-center gap-3">
          <Avatar a={me.avatar} label={me.name} size={64} />
          <div className="min-w-0">
            <p className="m-0 text-xl font-bold">{me.name}</p>
            <p className="nm-muted m-0 text-sm">{me.handle}</p>
          </div>
        </div>
      ) : null}
      <h2 className="nm-label mt-5 text-[26px]">their view of your album</h2>
      <AlbumScreen who="me" embedded preview />
    </div>
  );
}
