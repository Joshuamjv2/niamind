import { create } from 'zustand';
import type { Room, Space } from '@/data/api';

/** The "Start something" menu and what it opens that has no other home: creating a space, inviting to it, a pause. */
type CreateUi = {
  menuOpen: boolean;
  createSpaceOpen: boolean;
  /** the space to invite to; '' is Niamind itself */
  inviteFor: string | null;
  /** the room to invite to */
  inviteRoom: Room | null;
  /** the space being edited by its starter */
  editFor: Space | null;
  /** a space shown before you join it (its about and house rules), and what to do once you have */
  joinPreview: { space: Space; then?: () => void } | null;
  pausing: boolean;
  openMenu: () => void;
  closeMenu: () => void;
  startSpace: () => void;
  invite: (spaceId: string) => void;
  inviteTo: (room: Room) => void;
  pause: () => void;
  endPause: () => void;
  closeCreateSpace: () => void;
  closeInvite: () => void;
  editSpace: (space: Space) => void;
  closeEdit: () => void;
  previewJoin: (space: Space, then?: () => void) => void;
  closeJoin: () => void;
  closeAll: () => void;
};

export const useCreate = create<CreateUi>((set) => ({
  menuOpen: false,
  createSpaceOpen: false,
  inviteFor: null,
  inviteRoom: null,
  editFor: null,
  joinPreview: null,
  pausing: false,
  openMenu: () => set({ menuOpen: true }),
  closeMenu: () => set({ menuOpen: false }),
  startSpace: () => set({ menuOpen: false, createSpaceOpen: true }),
  invite: (inviteFor) => set({ createSpaceOpen: false, inviteFor }),
  inviteTo: (inviteRoom) => set({ inviteRoom }),
  pause: () => set({ menuOpen: false, pausing: true }),
  endPause: () => set({ pausing: false }),
  // Each sheet closes only itself, so a slow finish in one can never shut another that just opened.
  closeCreateSpace: () => set({ createSpaceOpen: false }),
  closeInvite: () => set({ inviteFor: null, inviteRoom: null }),
  editSpace: (editFor) => set({ editFor }),
  closeEdit: () => set({ editFor: null }),
  previewJoin: (space, then) => set({ joinPreview: then ? { space, then } : { space } }),
  closeJoin: () => set({ joinPreview: null }),
  closeAll: () =>
    set({
      menuOpen: false,
      createSpaceOpen: false,
      inviteFor: null,
      inviteRoom: null,
      editFor: null,
      joinPreview: null,
    }),
}));
