import { createFileRoute } from '@tanstack/react-router';
import { FindSpacesScreen } from '@/features/spaces/FindSpacesScreen';

export const Route = createFileRoute('/_app/spaces')({ component: FindSpacesScreen });
