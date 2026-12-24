import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { api, errorCode } from '@/data/api';
import { describeError } from '@/features/auth/messages';
import { Button, CodeBoxes, Sheet, useToast } from '@/ui';
import { useRefreshRooms } from './hooks';
import { useRoomUi } from './roomStore';

const SAYS: Record<string, string> = {
  wrong_code: 'That code doesn’t open a room.',
  full: 'This room is full right now.',
  not_started: 'You’re on the list. It hasn’t started yet.',
  not_found: 'That room has closed.',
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
        say(codeError(err));
        done?.();
      } else setError(codeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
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

/** From "Start something": join a room with a code, whichever space it's in. */
export function CodeSheet() {
  const { codeOpen, closeCode } = useRoomUi();
  return (
    <Sheet open={codeOpen} onClose={closeCode} title="Join with a code">
      {codeOpen ? <RoomCode done={closeCode} /> : null}
    </Sheet>
  );
}

export const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** A private room's link. Only a host has the code to put in it; anyone else's link asks for it. */
export async function shareRoom(room: { id: string; title: string; code?: string }): Promise<'copied' | 'shared'> {
  const url = `${window.location.origin}/rooms/${room.id}?code=${room.code ?? 'ask'}`;
  if (typeof navigator.share === 'function')
    try {
      await navigator.share({ title: `${room.title} on Niamind`, url });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'shared';
    }
  await navigator.clipboard.writeText(url);
  return 'copied';
}
