import { useState } from 'react';
import { api } from '@/data/api';
import { Button, useToast } from '@/ui';
import { useRefreshRooms } from './hooks';

/** Host tools: from now on, people need its code. There's no way back: people talk there knowing it's private. */
export function MakePrivate({ id }: { id: string }) {
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api.makeRoomPrivate();
      await refresh(id);
      say('Private now. Everyone here stays.');
    } catch {
      say('That did not work. Try again.');
      setBusy(false);
    }
  };
  return (
    <div className="mb-5">
      <h3 className="nm-heading mb-2">Who can come in</h3>
      {sure ? (
        <div className="rounded-2xl border-[1.5px] border-ink bg-butter px-3.5 py-3">
          <p className="m-0 mb-3 font-bold leading-snug">
            New people will need a code. Everyone here stays. It can’t be opened up again.
          </p>
          <div className="flex gap-2.5">
            <Button className="flex-1" disabled={busy} onClick={() => void go()}>
              Make it private
            </Button>
            <Button variant="secondary" onClick={() => setSure(false)}>
              Not now
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="m-0">The whole space</p>
          <Button variant="secondary" className="!min-h-11" onClick={() => setSure(true)}>
            Make it private
          </Button>
        </div>
      )}
    </div>
  );
}
