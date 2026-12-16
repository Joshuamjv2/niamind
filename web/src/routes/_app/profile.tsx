import { createFileRoute } from '@tanstack/react-router';
import { ProfilePreview } from '@/features/album/ProfilePreview';

export const Route = createFileRoute('/_app/profile')({ component: ProfilePreview });
