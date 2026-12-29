import { create } from 'zustand';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { emojiApi, type EmojiLibrary, type MadeEmoji } from '@/data/api/emojis';
import { useAuth } from '@/features/auth/store';
import { letterFor, lettersToCodes } from './inBox';
import { TOKEN, madeIn, withCodes } from './text';

export const libraryKey = ['me', 'emojis'] as const;
const oneKey = (code: string) => ['emoji', code] as const;

export const useLibrary = () =>
  useQuery({ queryKey: libraryKey, queryFn: emojiApi.library, staleTime: 5 * 60_000 }).data;

/** Turns :rolex: into yours, just before something is sent. */
export function useWithCodes() {
  const lib = useLibrary();
  return (text: string) => lettersToCodes(withCodes(text, lib));
}

/** Kept words back into a box to go on with: the codes as their letters, for the ones we know. */
export function useToBox() {
  const lib = useLibrary();
  const qc = useQueryClient();
  return (text: string) =>
    text.replace(TOKEN, (kept, _name: string, code: string) => {
      const e = lib?.emojis.find((x) => x.code === code) ?? qc.getQueryData<MadeEmoji | null>(oneKey(code));
      return e ? letterFor(e) : kept;
    });
}

/** Pictures that came along with something, for someone who can't ask for them (no account). */
export const bringEmojis = (qc: QueryClient, text: string, came: MadeEmoji[]) =>
  madeIn(text).forEach(({ code }) => qc.setQueryData(oneKey(code), came.find((e) => e.code === code) ?? null));

// every emoji on the screen asks at once: gathered into one question to the server
let waiting = new Map<string, ((e: MadeEmoji | null) => void)[]>();
let failing: ((e: unknown) => void)[] = [];
function look(code: string): Promise<MadeEmoji | null> {
  return new Promise((ok, no) => {
    if (!waiting.size) setTimeout(() => void ask(), 20);
    waiting.set(code, [...(waiting.get(code) ?? []), ok]);
    failing.push(no);
  });
}
async function ask() {
  const [now, no] = [waiting, failing];
  [waiting, failing] = [new Map(), []];
  const codes = [...now.keys()];
  try {
    for (let i = 0; i < codes.length; i += 60) {
      const part = codes.slice(i, i + 60);
      const found = await emojiApi.find(part);
      for (const c of part) now.get(c)!.forEach((ok) => ok(found.find((e) => e.code === c) ?? null));
    }
  } catch (e) {
    no.forEach((f) => f(e));
  }
}

export function useMadeOne(code: string) {
  const qc = useQueryClient();
  const out = useAuth((s) => s.status === 'signedOut');
  return useQuery({
    enabled: !out,
    queryKey: oneKey(code),
    queryFn: () => look(code),
    staleTime: 10 * 60_000,
    // one of yours is known already: nothing to wait for
    placeholderData: () => qc.getQueryData<EmojiLibrary>(libraryKey)?.emojis.find((e) => e.code === code),
  });
}
/** The picture behind a code: undefined while asking, null when it's gone. */
export const useMade = (code: string) => useMadeOne(code).data;

export async function refreshEmojis(qc: QueryClient, code?: string) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: libraryKey }),
    ...(code ? [qc.invalidateQueries({ queryKey: oneKey(code) })] : []),
  ]);
}
export function useRefreshEmojis() {
  const qc = useQueryClient();
  return (code?: string) => refreshEmojis(qc, code);
}

export type UsualEmoji = { emoji: string; name: string };
/** The emoji sheets live in the app shell: a message, a post or the picker can open them. */
export const useEmojiSheet = create<{
  made: string | null;
  usual: UsualEmoji | null;
  making: ((e: MadeEmoji) => void) | null;
  openMade: (code: string) => void;
  openUsual: (e: UsualEmoji) => void;
  make: (done: (e: MadeEmoji) => void) => void;
  close: () => void;
}>((set) => ({
  made: null,
  usual: null,
  making: null,
  openMade: (made) => set({ made, usual: null, making: null }),
  openUsual: (usual) => set({ usual, made: null, making: null }),
  make: (making) => set({ making, made: null, usual: null }),
  close: () => set({ made: null, usual: null, making: null }),
}));
