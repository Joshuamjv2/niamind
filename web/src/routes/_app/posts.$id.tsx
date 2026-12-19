import { createFileRoute } from '@tanstack/react-router';
import { PostScreen } from '@/features/feed/PostScreen';

export const Route = createFileRoute('/_app/posts/$id')({ component: PostScreen });
