import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { SettingsPart } from './parts';

const line =
  'flex min-h-14 w-full items-center gap-3 border-0 border-b border-dashed border-line bg-transparent px-0 py-2 text-left text-ink';

function Inside({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <>
      <span className="flex-none font-bold">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-sm text-muted">{value}</span>
      <span aria-hidden="true" className="flex-none text-2xl leading-none">
        ›
      </span>
    </>
  );
}

/** One line of Settings, with how it's set now: to a page of its own… */
export function PartLine({ part, label, value }: { part: SettingsPart; label: string; value?: ReactNode }) {
  return (
    <Link to="/settings" search={{ part }} className={line}>
      <Inside label={label} value={value} />
    </Link>
  );
}

/** …to the team's pages… */
export function TeamLine() {
  return (
    <Link to="/team" className={line}>
      <Inside label="The Niamind team" />
    </Link>
  );
}

/** …or straight to a sheet. */
export function SheetLine({ label, value, onOpen }: { label: string; value?: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className={line}>
      <Inside label={label} value={value} />
    </button>
  );
}
