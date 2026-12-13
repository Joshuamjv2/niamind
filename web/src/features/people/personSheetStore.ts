import { create } from 'zustand';

/** Whose card is open. The sheet lives in the app shell so a post, a room or the circle can open it. */
export const usePersonSheet = create<{ id: string | null; open: (id: string) => void; close: () => void }>((set) => ({
  id: null,
  open: (id) => set({ id: id === 'me' ? null : id }),
  close: () => set({ id: null }),
}));
