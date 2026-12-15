import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/data/api/auth';
import type { ApiUser } from '@/data/api/dto';
import { useAuth } from '@/features/auth/store';
import { ME } from '@/mocks/data';
import { env } from '@/lib/env';
import { toFace, type Face } from '@/ui/face';

/** The face you have now: the one you made, or the plain one the server gave you until you make one. */
export function myFace(user: ApiUser | null): Face {
  if (env.mockData) return toFace(ME.avatar); // sample people: your posts carry the demo face
  return toFace(user?.profile.avatar ?? user?.profile.avatar_drawn);
}

/** Save your face, then refresh everything that shows it (posts, rooms, letters). */
export function useSaveFace() {
  const qc = useQueryClient();
  const setUser = useAuth((s) => s.setUser);
  const user = useAuth((s) => s.user);
  return useMutation({
    mutationFn: async (face: Face) => {
      if (env.mockData) Object.assign(ME.avatar, face); // sample data: your posts carry this same object
      if (env.useMocks) return user ? { ...user, profile: { ...user.profile, avatar_drawn: face, avatar: face } } : null;
      return authApi.updateProfile({ avatar_drawn: face });
    },
    onSuccess: (u) => {
      if (u) setUser(u);
      void qc.invalidateQueries();
    },
  });
}
