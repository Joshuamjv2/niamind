import { create } from 'zustand';

/** The room you are looking at, so the notebook can tag a note with it and offer to share it there. */
type NotebookRoom = { id: string; title: string; share: boolean } | null;

type UiState = {
  notebookOpen: boolean;
  setNotebook: (v: boolean) => void;
  notebookRoom: NotebookRoom;
  setNotebookRoom: (r: NotebookRoom) => void;
};
export const useUi = create<UiState>((set) => ({
  notebookOpen: false,
  setNotebook: (notebookOpen) => set({ notebookOpen }),
  notebookRoom: null,
  setNotebookRoom: (notebookRoom) => set({ notebookRoom }),
}));
