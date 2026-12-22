import { Link } from '@tanstack/react-router';
import { useUpdatesDot } from '@/features/updates/useUpdatesDot';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Dot, LogoIcon, Wordmark } from '@/ui';
import {
  BellIcon,
  BreatheIcon,
  CircleIcon,
  GlobeIcon,
  HomeIcon,
  PenIcon,
  PlusIcon,
  SearchIcon,
  UserIcon,
} from './icons';
import { useCreate } from '@/features/create/createStore';

const tabs = [
  { to: '/', label: 'Home', icon: <HomeIcon /> },
  { to: '/search', label: 'Search', icon: <SearchIcon size={22} /> },
  { to: '/out-there', label: 'Out there', icon: <GlobeIcon /> },
  { to: '/circle', label: 'Circle', icon: <CircleIcon /> },
  { to: '/updates', label: 'Updates', icon: <BellIcon /> },
] as const;

// every item is the same pill; hover is the shared one in index.css
const item =
  'relative flex min-h-12 items-center justify-center gap-3 rounded-full bg-transparent px-3 text-base font-semibold text-ink lg:justify-start lg:px-5';
// the page you are on: a soft tint and a bolder label, no outline or shadow
const current = '!bg-mustard/40 !font-bold';

/** Tablet and desktop navigation: icons only when narrow, icons and words from 1024px. The phone keeps its bottom island. */
export function SideNav() {
  const { openMenu, pause } = useCreate();
  const { data: letters } = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const unread = !!letters?.some((l) => l.dir === 'in' && !l.opened);
  const news = useUpdatesDot();

  return (
    <aside className="hidden h-dvh w-20 flex-none flex-col py-5 md:flex lg:w-60">
      <Link
        to="/"
        aria-label="Niamind, home"
        className="mb-6 flex min-h-12 items-center justify-center px-3 lg:justify-start lg:px-4"
      >
        <LogoIcon size={40} className="lg:hidden" />
        <Wordmark height={30} title={null} className="max-lg:hidden" />
      </Link>
      <button
        type="button"
        aria-haspopup="dialog"
        title="Start something"
        onClick={openMenu}
        className="nm-press mb-4 flex min-h-12 items-center justify-center gap-2 rounded-full border-[1.5px] border-ink bg-teal px-3 font-bold text-white shadow-[2px_2px_0_var(--color-shadow)] lg:justify-start lg:px-4"
      >
        <PlusIcon size={22} />
        <span className="max-lg:sr-only">Start something</span>
      </button>
      <nav aria-label="Main">
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {tabs.map((t) => (
            <li key={t.to}>
              <Link
                to={t.to}
                title={t.label}
                activeOptions={{ exact: t.to === '/' }}
                className={item}
                activeProps={{ className: current, 'aria-current': 'page' }}
              >
                {t.icon}
                <span className="max-lg:sr-only">{t.label}</span>
                {t.to === '/circle' && unread ? (
                  <span className="absolute right-3 top-2.5 lg:static lg:ml-auto">
                    <Dot label="A letter has arrived" />
                  </span>
                ) : null}
                {t.to === '/updates' && news ? (
                  <span className="absolute right-3 top-2.5 lg:static lg:ml-auto">
                    <Dot label="Something new" />
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-auto flex flex-col gap-1.5">
        <button type="button" title="Take a minute" onClick={pause} className={item}>
          <BreatheIcon />
          <span className="max-lg:sr-only">Take a minute</span>
        </button>
        <Link
          to="/journal"
          title="Your journal"
          className={item}
          activeProps={{ className: current, 'aria-current': 'page' }}
        >
          <PenIcon />
          <span className="max-lg:sr-only">Your journal</span>
        </Link>
        <Link
          to="/settings"
          title="Settings"
          className={item}
          activeProps={{ className: current, 'aria-current': 'page' }}
        >
          <UserIcon />
          <span className="max-lg:sr-only">Settings</span>
        </Link>
      </div>
    </aside>
  );
}
