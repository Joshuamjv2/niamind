import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { RoomScreen } from '@/features/rooms/RoomScreen';

/** `code`: a private room's code, from its host's link; "ask" from anyone else's, so whoever opens it is asked for it. `in`: its space. */
export const Route = createFileRoute('/_app/rooms/$id')({
  validateSearch: z.object({
    code: z.coerce
      .string()
      .regex(/^(\d{6}|ask)$/)
      .optional()
      .catch(undefined),
    in: z
      .string()
      .regex(/^[a-z0-9-]{1,80}$/)
      .optional()
      .catch(undefined),
  }),
  component: RoomScreen,
});
