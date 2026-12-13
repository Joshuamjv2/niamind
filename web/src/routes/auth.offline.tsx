import { createFileRoute } from '@tanstack/react-router';
import { OfflineScreen } from '@/features/auth/screens/OfflineScreen';

export const Route = createFileRoute('/auth/offline')({ component: OfflineScreen });
