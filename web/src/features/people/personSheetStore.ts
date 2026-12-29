import { create } from 'zustand';

/** Whose card is open. The sheet lives in the app shell so a post, a room or the circle can open it. */
export const usePersonSheet = create<{
  id: string | null;
  /** you host the room they're in: their card can remove them from it */
  from?: { roomId: string; name: string } | undefined;
  open: (id: string, from?: { roomId: string; name: string }) => void;
  close: () => void;
}>((set) => ({
  id: null,
  open: (id, from) => set({ id: id === 'me' ? null : id, from }),
  close: () => set({ id: null }),
}));
