import type { ReactNode } from 'react';
import { Sheet } from './Sheet';

/** `on` makes it a switch: it shows on or off, and a tap flips it. */
export type QuickAction = { label: string; icon?: ReactNode; danger?: boolean; on?: boolean; onSelect: () => void };

/** The few things you can do with something you pressed and held: a short list, one tap each. */
export function QuickMenu({
  open,
  onClose,
  title,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  actions: QuickAction[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <ul className="m-0 flex list-none flex-col p-0">
        {actions.map((a) => (
          <li key={a.label} className="border-b border-dashed border-line last:border-b-0">
            <button
              type="button"
              {...(a.on !== undefined ? { role: 'switch', 'aria-checked': a.on } : {})}
              onClick={() => {
                onClose();
                a.onSelect();
              }}
              className={`flex min-h-12 w-full items-center gap-3 bg-transparent px-1 text-left text-[16px] font-bold ${a.danger ? 'text-rust-deep' : 'text-ink'}`}
            >
              {a.icon ? (
                <span aria-hidden="true" className="grid w-6 place-items-center">
                  {a.icon}
                </span>
              ) : null}
              <span className="flex-1">{a.label}</span>
              {a.on !== undefined ? (
                <span
                  aria-hidden="true"
                  className={[
                    'relative h-7 w-12 flex-none rounded-full border-[1.5px] border-ink',
                    a.on ? 'bg-teal' : 'bg-cream',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'absolute top-[3px] size-[19px] rounded-full border-[1.5px] border-ink bg-paper',
                      a.on ? 'left-[23px]' : 'left-[3px]',
                    ].join(' ')}
                  />
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
