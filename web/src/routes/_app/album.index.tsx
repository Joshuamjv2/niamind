import { createFileRoute } from '@tanstack/react-router';
import { AlbumScreen } from '@/features/album/AlbumScreen';

export const Route = createFileRoute('/_app/album/')({ component: () => <AlbumScreen who="me" /> });
