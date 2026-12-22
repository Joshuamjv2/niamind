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
}: {
  name: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  action?: string;
}) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const ok = typed.trim().toLowerCase() === name.trim().toLowerCase();
  return (
    <div className="flex flex-col gap-2.5">
      <label htmlFor={id} className="text-[15px] font-bold">
        Type <span className="select-all rounded bg-sand px-1">{name}</span> to {action.toLowerCase()} it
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
          Keep it
        </Button>
        <Button type="button" className="flex-1 !bg-rust-deep !text-paper" disabled={!ok || busy} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </div>
  );
}
