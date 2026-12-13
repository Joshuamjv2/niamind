import { create } from 'zustand';

/** The "Start something" menu and what it opens that has no other home: creating a space, inviting to it, a pause. */
type CreateUi = {
  menuOpen: boolean;
  createSpaceOpen: boolean;
  inviteFor: string | null;
  pausing: boolean;
  openMenu: () => void;
  closeMenu: () => void;
  startSpace: () => void;
  invite: (spaceId: string) => void;
  pause: () => void;
  endPause: () => void;
  closeCreateSpace: () => void;
  closeInvite: () => void;
  closeAll: () => void;
};

export const useCreate = create<CreateUi>((set) => ({
  menuOpen: false,
  createSpaceOpen: false,
  inviteFor: null,
  pausing: false,
  openMenu: () => set({ menuOpen: true }),
  closeMenu: () => set({ menuOpen: false }),
  startSpace: () => set({ menuOpen: false, createSpaceOpen: true }),
  invite: (inviteFor) => set({ createSpaceOpen: false, inviteFor }),
  pause: () => set({ menuOpen: false, pausing: true }),
  endPause: () => set({ pausing: false }),
  // Each sheet closes only itself, so a slow finish in one can never shut another that just opened.
  closeCreateSpace: () => set({ createSpaceOpen: false }),
  closeInvite: () => set({ inviteFor: null }),
  closeAll: () => set({ menuOpen: false, createSpaceOpen: false, inviteFor: null }),
}));
