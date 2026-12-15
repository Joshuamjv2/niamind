import { createFileRoute } from '@tanstack/react-router';
import { AlbumScreen } from '@/features/album/AlbumScreen';

function FriendAlbum() {
  const { id } = Route.useParams();
  return <AlbumScreen key={id} who={id} />;
}

export const Route = createFileRoute('/_app/album/$id')({ component: FriendAlbum });
