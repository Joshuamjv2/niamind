import { Sheet, TypeToConfirm } from '@/ui';
import { useAuth } from '@/features/auth/store';

type Keeper = { name: string; handle: string };

/** Before someone stops looking after a space: what that means, and their handle typed out, so it's never a slip. */
export function RemoveKeeper({
  keeper: k,
  space,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  keeper: Keeper | null;
  space: string;
  busy: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (k: Keeper) => void;
}) {
  const me = useAuth((s) => s.user?.handle);
  const you = !!k && k.handle.replace(/^@/, '') === me?.replace(/^@/, '');
  return (
    <Sheet open={!!k} onClose={onClose} title={you ? `Stop looking after ${space}?` : `Remove ${k?.name ?? ''}?`}>
      {k ? (
        <>
          <p className="m-0 mb-4">
            {you ? 'You' : 'They'} won’t be able to edit {space} or answer its reports any more.{' '}
            {you ? 'You stay' : 'They stay'} a member.
          </p>
          <TypeToConfirm
            key={k.handle}
            name={k.handle}
            action={you ? 'Stop' : 'Remove'}
            what={you ? '' : 'them'}
            keep="Cancel"
            busy={busy}
            onCancel={onClose}
            onConfirm={() => onConfirm(k)}
          />
          {error ? (
            <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
              {error}
            </p>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}
