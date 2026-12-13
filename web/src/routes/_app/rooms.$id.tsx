import { createFileRoute } from '@tanstack/react-router';
import { RoomScreen } from '@/features/rooms/RoomScreen';

export const Route = createFileRoute('/_app/rooms/$id')({ component: RoomScreen });
