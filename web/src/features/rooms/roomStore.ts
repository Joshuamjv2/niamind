import { create } from 'zustand';

/** Which room sheets are open, and how much of each room's chat you have already seen (for the dot on the room bar). */
type RoomUi = {
  joinId: string | null;
  openRoomSpace: string | null | undefined;
  composeSpace: string | null | undefined;
  seen: Record<string, number>;
  askJoin: (id: string) => void;
  startRoom: (spaceId?: string | null) => void;
  compose: (spaceId?: string | null) => void;
  markSeen: (roomId: string, count: number) => void;
  closeJoin: () => void;
  closeOpenRoom: () => void;
  closeCompose: () => void;
  close: () => void;
};

export const useRoomUi = create<RoomUi>((set) => ({
  joinId: null,
  openRoomSpace: undefined,
  composeSpace: undefined,
  seen: {},
  askJoin: (joinId) => set({ joinId }),
  startRoom: (spaceId = null) => set({ openRoomSpace: spaceId }),
  compose: (spaceId = null) => set({ composeSpace: spaceId }),
  markSeen: (roomId, count) => set((s) => (s.seen[roomId] === count ? s : { seen: { ...s.seen, [roomId]: count } })),
  // Each sheet closes only itself (see Sheet: a slow finish must never shut a sheet that just opened).
  closeJoin: () => set({ joinId: null }),
  closeOpenRoom: () => set({ openRoomSpace: undefined }),
  closeCompose: () => set({ composeSpace: undefined }),
  close: () => set({ joinId: null, openRoomSpace: undefined, composeSpace: undefined }),
}));
