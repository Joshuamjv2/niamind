import { createFileRoute } from '@tanstack/react-router';
import { TeamPartScreen } from '@/features/team/TeamScreen';

/** One screen of the Team page: /team/approve, /team/spaces… */
export const Route = createFileRoute('/_app/team/$part')({ component: Part });

function Part() {
  const { part } = Route.useParams();
  return <TeamPartScreen key={part} part={part} />;
}
