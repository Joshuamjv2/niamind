import { useId, useState } from 'react';
import { Button } from './Button';

/**
 * For deleting something that holds a lot (a space, a collection): type its name to unlock the button.
 * Case and spaces around it don't matter.
 */
export function TypeToConfirm({
  name,
  busy,
  onConfirm,
  onCancel,
  action = 'Delete',
  what = 'it',
  keep = 'Keep it',
}: {
  name: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  action?: string;
  what?: string;
  keep?: string;
}) {
  const id = useId();
  const [typed, setTyped] = useState('');
  // a handle counts with or without its @
  const plain = (s: string) => s.trim().toLowerCase().replace(/^@/, '');
  const ok = plain(typed) === plain(name);
  return (
    <div className="flex flex-col gap-2.5">
      <label htmlFor={id} className="text-[15px] font-bold">
        Type <span className="select-all rounded bg-sand px-1">{name}</span> to {action.toLowerCase()} {what}
      </label>
      <input
        id={id}
        className="nm-field"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      <div className="mt-1.5 flex gap-2.5">
        <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
          {keep}
        </Button>
        <Button
          type="button"
          className="flex-1 !bg-rust-deep !text-paper disabled:!opacity-40"
          disabled={!ok || busy}
          onClick={onConfirm}
        >
          {action}
        </Button>
      </div>
    </div>
  );
}
