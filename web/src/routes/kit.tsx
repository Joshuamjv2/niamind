import { createFileRoute } from '@tanstack/react-router';
import { KitGallery } from '@/features/kit/KitGallery';

export const Route = createFileRoute('/kit')({ component: KitGallery });
