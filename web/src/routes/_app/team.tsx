import { createFileRoute } from '@tanstack/react-router';
import { TeamScreen } from '@/features/team/TeamScreen';

/** The Niamind team's page. Anyone else is sent home (and the server answers them 404). */
export const Route = createFileRoute('/_app/team')({ component: TeamScreen });
