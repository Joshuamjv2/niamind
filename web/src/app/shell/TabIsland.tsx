import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Dot } from '@/ui';
import { CircleIcon, GlobeIcon, HomeIcon, PlusIcon } from './icons';
import { useCreate } from '@/features/create/createStore';

const tabs = [
  { to: '/', label: 'Home', icon: <HomeIcon /> },
  { to: '/out-there', label: 'Out there', icon: <GlobeIcon /> },
  { to: '/circle', label: 'Circle', icon: <CircleIcon /> },
] as const;

export function TabIsland() {
  const { data: letters } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const unread = !!letters?.some((l) => l.dir === 'in' && !l.opened);
  const openMenu = useCreate((s) => s.openMenu);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 md:hidden bottom-0 flex justify-center px-4" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))', zIndex: 'var(--z-bar)' as unknown as number }}>
      <ul className="m-0 flex w-full max-w-[420px] list-none gap-1 rounded-full border-[1.5px] border-ink bg-paper p-1.5 shadow-[3px_3px_0_var(--color-shadow)]">
        {tabs.flatMap((t, i) => [
          ...(i === 2
            ? [
                <li key="plus" className="flex flex-none items-center px-1">
                  <button type="button" aria-label="Start something" aria-haspopup="dialog" onClick={openMenu} className="nm-press grid size-12 place-items-center rounded-full border-[1.5px] border-ink bg-teal text-white shadow-[2px_2px_0_var(--color-shadow)]">
                    <PlusIcon />
                  </button>
                </li>,
              ]
            : []),
          <li key={t.to} className="flex-1">
            <Link
              to={t.to}
              activeOptions={{ exact: t.to === '/' }}
              className="group relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-full text-xs font-semibold text-muted"
              activeProps={{ className: '!font-bold !text-ink', 'aria-current': 'page' }}
            >
              {/* the page you are on: a small tinted pill behind the icon */}
              <span className="grid h-7 w-12 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-mustard/60">{t.icon}</span>
              <span>{t.label}</span>
              {t.to === '/circle' && unread ? (
                <span className="absolute right-6 top-1.5"><Dot label="A letter has arrived" /></span>
              ) : null}
            </Link>
          </li>,
        ])}
      </ul>
    </nav>
  );
}
