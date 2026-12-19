import { create } from 'zustand';

/**
 * The list you opened a post from (the feed, a space, someone's posts, your kept posts), in its order, so the
 * post page can step to the one before or after. Opening a post from a link elsewhere has no list: no arrows.
 */
export const usePostNav = create<{ ids: string[]; setIds: (ids: string[]) => void }>((set) => ({
  ids: [],
  setIds: (ids) => set((s) => (s.ids.length === ids.length && s.ids.every((x, i) => x === ids[i]) ? s : { ids })),
}));

/** Call from a list of posts: whenever it shows, it becomes the list to step through. */
export function rememberPostOrder(ids: string[]) {
  usePostNav.getState().setIds(ids);
}
