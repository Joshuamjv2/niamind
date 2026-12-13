import { Wordmark } from '@/ui';
import { Link } from '@tanstack/react-router';
import { BreatheIcon, PenIcon, UserIcon } from './icons';
import { useCreate } from '@/features/create/createStore';

// each icon carries its word, so nobody has to guess what it does
const item = 'flex min-h-12 min-w-14 flex-col items-center justify-center gap-0.5 rounded-full bg-transparent px-1.5 text-[12px] font-bold leading-none text-ink no-underline';

export function TopBar() {
  const pause = useCreate((s) => s.pause);
  return (
    <header className="flex items-center justify-between px-4 pb-1 pt-3 md:hidden">
      <Link to="/" aria-label="Niamind, home" className="flex min-h-12 items-center">
        <Wordmark height={26} title={null} />
      </Link>
      <nav aria-label="Quick" className="flex items-center gap-0.5">
        <button type="button" onClick={pause} className={item}>
          <BreatheIcon />
          Pause
        </button>
        <Link to="/journal" className={item}>
          <PenIcon />
          Journal
        </Link>
        <Link to="/settings" className={item}>
          <UserIcon />
          You
        </Link>
      </nav>
    </header>
  );
}
