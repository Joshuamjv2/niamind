import { create } from 'zustand';

/** Which post's comments or likers are open. The sheets live in the app shell, so Home and the feed share them. */
export const usePostSheets = create<{
  comments: string | null;
  likers: string | null;
  openComments: (id: string) => void;
  openLikers: (id: string) => void;
  close: () => void;
}>((set) => ({
  comments: null,
  likers: null,
  openComments: (id) => set({ comments: id, likers: null }),
  openLikers: (id) => set({ likers: id, comments: null }),
  close: () => set({ comments: null, likers: null }),
}));
