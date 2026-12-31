import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Dot } from '@/ui';
import { CircleIcon, GlobeIcon, HomeIcon, PlusIcon, SearchIcon } from './icons';
import { useCreate } from '@/features/create/createStore';

const tabs = [
  { to: '/', label: 'Home', icon: <HomeIcon /> },
  { to: '/search', label: 'Search', icon: <SearchIcon size={22} /> },
  { to: '/out-there', label: 'Out there', icon: <GlobeIcon /> },
  { to: '/circle', label: 'Circle', icon: <CircleIcon /> },
] as const;

/**
 * Phones: a plain bar along the bottom edge, like most apps. Content scrolls above it, never under it.
 * The + in the middle starts anything.
 */
export function TabIsland() {
  const { data: letters } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const unread = !!letters?.some((l) => l.dir === 'in' && !l.opened);
  const openMenu = useCreate((s) => s.openMenu);
  const link = (t: (typeof tabs)[number]) => (
    <li key={t.to} className="flex-1">
      <Link
        to={t.to}
        aria-label={t.label}
        activeOptions={{ exact: t.to === '/' }}
        className="group relative flex h-14 flex-col items-center justify-center text-muted"
        activeProps={{ className: '!text-ink', 'aria-current': 'page' }}
      >
        <span className="grid h-7 w-12 place-items-center rounded-full group-aria-[current=page]:bg-mustard/60">
          {t.icon}
        </span>
        <span aria-hidden="true" className="mt-0.5 text-[11px] font-bold leading-none">
          {t.label}
        </span>
        {t.to === '/circle' && unread ? (
          <span className="absolute right-[calc(50%-18px)] top-1">
            <Dot label="A letter has arrived" />
          </span>
        ) : null}
      </Link>
    </li>
  );
  return (
    <nav
      aria-label="Tabs"
      className="fixed inset-x-0 bottom-0 border-t-[1.5px] border-ink bg-paper md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)', zIndex: 'var(--z-bar)' as unknown as number }}
    >
      <ul className="m-0 mx-auto flex max-w-[480px] list-none items-center p-0 px-2">
        {link(tabs[0])}
        {link(tabs[1])}
        <li className="flex flex-1 justify-center">
          <button
            type="button"
            aria-label="Start something"
            aria-haspopup="dialog"
            onClick={openMenu}
            className="nm-press grid h-10 w-[52px] place-items-center rounded-[12px] border-[1.5px] border-ink bg-teal text-white"
          >
            <PlusIcon size={22} />
          </button>
        </li>
        {link(tabs[2])}
        {link(tabs[3])}
      </ul>
    </nav>
  );
}
