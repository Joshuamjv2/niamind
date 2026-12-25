import { create } from 'zustand';

/** Which space's friends are being looked at. The sheet lives in the app shell, over whatever showed the line. */
export const useFriendsHere = create<{ space: string | null; open: (space: string) => void; close: () => void }>(
  (set) => ({
    space: null,
    open: (space) => set({ space }),
    close: () => set({ space: null }),
  }),
);
