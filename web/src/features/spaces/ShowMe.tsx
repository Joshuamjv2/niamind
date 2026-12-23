import { Switch } from '@/ui';

export const SHOW_ME = 'Let my friends see I’m here';

/** Beside Join: whether friends will see you in this space. Off until you say so. */
export function ShowMe({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="rounded-2xl border-[1.5px] border-ink bg-paper px-3 py-1">
      <Switch label={SHOW_ME} on={on} onChange={onChange} />
    </div>
  );
}
