/** Someone tapped Join on a room's page but wasn't signed in yet: which room, for a day (rooms are short). */
const KEY = 'nm-room';
const DAY = 24 * 60 * 60 * 1000;
export type PendingRoom = { id: string; code?: string; in?: string };

export function rememberRoomToJoin(r: PendingRoom) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch {
    /* private mode: they can open the link again */
  }
}

export function pendingRoom(): PendingRoom | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    if (v && typeof v.at === 'number' && Date.now() - v.at < DAY && /^[0-9a-f-]{36}$/.test(String(v.id)))
      return {
        id: String(v.id),
        ...(/^(\d{6}|ask)$/.test(String(v.code)) ? { code: String(v.code) } : {}),
        ...(/^[a-z0-9-]{1,80}$/.test(String(v.in)) && v.in ? { in: String(v.in) } : {}),
      };
  } catch {
    /* nothing remembered */
  }
  forgetRoom();
  return null;
}

export function forgetRoom() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to forget */
  }
}
