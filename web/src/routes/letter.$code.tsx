import { createFileRoute } from '@tanstack/react-router';
import { useAuth } from '@/features/auth/store';
import { OpenLetter } from '@/features/letters/OpenLetter';

/** A letter from a link (niamind.com/letters/<code> comes here once the seal is broken). Anyone can read it. */
export const Route = createFileRoute('/letter/$code')({
  beforeLoad: () => useAuth.getState().bootstrap(),
  component: OpenLetter,
});
