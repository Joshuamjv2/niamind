import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { api, errorCode, type Room } from '@/data/api';
import { env } from '@/lib/env';
import { shareLink } from '@/features/spaces/sharePage';
import { describeError } from '@/features/auth/messages';
import { Button, CodeBoxes, useToast } from '@/ui';
import { useRefreshRooms } from './hooks';

const SAYS: Record<string, string> = {
  wrong_code: 'That code doesn’t open a room.',
  full: 'This room is full right now.',
  not_started: 'It hasn’t started yet.',
  not_found: 'That room has closed.',
  removed: 'The host removed you from this room.',
};
export const codeError = (e: unknown) => SAYS[errorCode(e) ?? ''] ?? describeError(e);

/** Give a code and go straight in, like a meeting: no need to find the room first. */
export function useComeIn() {
  const navigate = useNavigate();
  const refresh = useRefreshRooms();
  return async (code: string) => {
    const id = await api.enterRoom(code);
    try {
      await api.joinRoom(id);
    } finally {
      await refresh(id); // let in, even if it's full or hasn't started: it's in the list now
    }
    void navigate({ to: '/rooms/$id', params: { id }, search: {}, replace: true });
  };
}

export function RoomCode({ done }: { done?: () => void }) {
  const comeIn = useComeIn();
  const say = useToast((s) => s.say);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (code.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await comeIn(code);
      done?.();
    } catch (err) {
      setCode('');
      if (errorCode(err) === 'not_started') {
        say(codeError(err)); // what's on screen turns into the room that's coming up
      } else setError(codeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <p className="m-0 mb-3 text-[17px] leading-snug">
        <b className="block">Type the 6-digit code to come in</b>
        Ask the host for it.
      </p>
      <CodeBoxes label="The room’s code" autoFocus value={code} onChange={setCode} wrong={!!error && !code} />
      {error && !code ? (
        <p role="alert" className="m-0 mt-2 font-bold">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="mt-4 w-full" disabled={code.length < 6 || busy}>
        Come in
      </Button>
    </form>
  );
}

export const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/**
 * A room's page on the website: what it's about and when, for anyone. A private one's link asks for its code, which
 * its host passes on apart from it: a link that gets around lets nobody in. The others say which space they're in,
 * for after the room has ended.
 */
export function shareRoom(room: Pick<Room, 'id' | 'title' | 'spaceId' | 'code'>) {
  const q = room.code || room.spaceId === 'open' ? '' : `?in=${encodeURIComponent(room.spaceId)}`;
  return shareLink(`${room.code ? 'A private room' : room.title} on Niamind`, `${env.siteUrl}/rooms/${room.id}${q}`);
}
