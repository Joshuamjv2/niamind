import { createFileRoute } from '@tanstack/react-router';
import { UpdatesScreen } from '@/features/updates/UpdatesScreen';

export const Route = createFileRoute('/_app/updates')({ component: UpdatesScreen });
