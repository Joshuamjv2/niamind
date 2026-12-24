import { create } from 'zustand';
import { api, type RoomMessage } from '@/data/api';

/** Something you said that is still on its way: shown in the chat at once, until the server's copy takes its place. */
export type Outgoing = {
  key: string;
  roomId: string;
  text: string;
  voice?: { blob: Blob; secs: number };
  state: 'sending' | 'failed';
  /** the server's id, once it has it */
  id?: string;
  /** what you had already said here, so an older line with the same words isn't taken for this one */
  before: Set<string>;
};

export const useOutbox = create<{ list: Outgoing[] }>(() => ({ list: [] }));

const change = (key: string, patch: Partial<Outgoing>) =>
  useOutbox.setState((s) => ({ list: s.list.map((o) => (o.key === key ? { ...o, ...patch } : o)) }));
export const forget = (key: string) => useOutbox.setState((s) => ({ list: s.list.filter((o) => o.key !== key) }));

let next = 0;
let line: Promise<unknown> = Promise.resolve(); // one at a time, so they arrive in the order you said them

/** `refresh` fetches the chat again; once that's done the server's copy stands in for this one. */
function deliver(o: Outgoing, refresh: () => Promise<unknown>): Promise<void> {
  const go = async () => {
    try {
      const sent = await (o.voice ? api.sendRoomVoice(o.voice.blob, o.voice.secs) : api.sendRoomMessage(o.text));
      const id = (sent as { id?: unknown } | null)?.id;
      if (typeof id === 'string') change(o.key, { id });
    } catch {
      return change(o.key, { state: 'failed' });
    }
    // not awaited: the next one needn't wait for the chat to load
    void refresh()
      .catch(() => undefined)
      .then(() => forget(o.key));
  };
  const mine = line.then(go);
  line = mine;
  return mine;
}

/** Say something in the room you are in. It's in the chat at once; if it doesn't get there, the chat says so. */
export function sayInRoom(
  roomId: string,
  what: { text: string } | { voice: { blob: Blob; secs: number } },
  messages: RoomMessage[],
  refresh: () => Promise<unknown>,
) {
  const o: Outgoing = {
    key: `out${++next}`,
    roomId,
    text: '',
    ...what,
    state: 'sending',
    before: new Set(messages.filter((m) => m.author.id === 'me').map((m) => m.id)),
  };
  useOutbox.setState((s) => ({ list: [...s.list, o] }));
  void deliver(o, refresh);
}

export function sayAgain(o: Outgoing, refresh: () => Promise<unknown>) {
  change(o.key, { state: 'sending' });
  void deliver(o, refresh);
}

/** Which of these the server's list already shows, so nothing is ever in the chat twice. */
export function arrived(list: Outgoing[], messages: RoomMessage[]): Set<string> {
  const taken = new Set(list.flatMap((o) => (o.id ? [o.id] : [])));
  const there = new Set<string>();
  for (const o of list) {
    const m = o.id
      ? messages.find((x) => x.id === o.id)
      : messages.find(
          (x) =>
            x.author.id === 'me' &&
            !taken.has(x.id) &&
            !o.before.has(x.id) &&
            (o.voice ? !!x.voice : !x.voice && x.text === o.text),
        );
    if (m) {
      taken.add(m.id);
      there.add(o.key);
    }
  }
  return there;
}
