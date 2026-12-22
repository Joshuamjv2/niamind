import { create } from 'zustand';
import { useToast } from '@/ui';
import { env } from '@/lib/env';

const MAX_FAVOURITES = 4;

type SpacesState = {
  favourites: string[];
  muted: string[];
  /** spaces whose new posts you have looked at this session */
  seen: string[];
  markSeen: (id: string) => void;
  pickerOpen: boolean;
  openPicker: () => void;
  closePicker: () => void;
  toggleFavourite: (id: string) => void;
  toggleMute: (id: string) => void;
};

export const useSpaces = create<SpacesState>((set, get) => ({
  // the mock's demo favourites; a real account starts with none and stars its own
  favourites: env.mockData ? ['night', 'scared', 'grief', 'work'] : [],
  muted: [],
  seen: [],
  markSeen: (id) => set((s) => (s.seen.includes(id) ? s : { seen: [...s.seen, id] })),
  pickerOpen: false,
  openPicker: () => set({ pickerOpen: true }),
  closePicker: () => set({ pickerOpen: false }),
  toggleFavourite: (id) => {
    const { favourites } = get();
    if (favourites.includes(id)) return set({ favourites: favourites.filter((f) => f !== id) });
    if (favourites.length >= MAX_FAVOURITES)
      return useToast.getState().say('Four favourites at most. Un-star one first.');
    set({ favourites: [...favourites, id] });
  },
  toggleMute: (id) =>
    set((s) => ({ muted: s.muted.includes(id) ? s.muted.filter((m) => m !== id) : [...s.muted, id] })),
}));
