import { useState } from 'react';
import { useUpdatesDot } from '@/features/updates/useUpdatesDot';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { QuickMenu, Wordmark, useLongPress, useToast } from '@/ui';
import { useAuth } from '@/features/auth/store';
import { describeError } from '@/features/auth/messages';
import { BreatheIcon, UserIcon, BellIcon } from './icons';
import { useCreate } from '@/features/create/createStore';

// each icon carries its word, so nobody has to guess what it does
const item =
  'flex min-h-11 min-w-12 flex-col items-center justify-center gap-0.5 rounded-full bg-transparent px-1.5 text-[11px] font-bold leading-none text-ink no-underline';

/** Phones: the logo, Pause, and You (press and hold You for your profile, settings or signing out). */
export function TopBar() {
  const pause = useCreate((s) => s.pause);
  const navigate = useNavigate();
  const router = useRouter();
  const signOut = useAuth((s) => s.signOut);
  const say = useToast((s) => s.say);
  const [menu, setMenu] = useState(false);
  const hold = useLongPress(() => setMenu(true));
  const news = useUpdatesDot();
  return (
    <header className="flex items-center justify-between px-4 pt-2 md:hidden">
      <Link to="/" aria-label="Niamind, home" className="flex min-h-11 items-center">
        <Wordmark height={24} title={null} />
      </Link>
      <nav aria-label="Quick" className="flex items-center gap-0.5">
        <button type="button" onClick={pause} className={item}>
          <BreatheIcon />
          Pause
        </button>
        <Link to="/updates" className={`${item} relative`} aria-label={news ? 'Updates, something new' : 'Updates'}>
          <BellIcon />
          Updates
          {news ? (
            <span
              aria-hidden="true"
              className="absolute right-3 top-1 size-2.5 rounded-full bg-rust ring-2 ring-cream"
            />
          ) : null}
        </Link>
        <Link to="/settings" className={item} aria-haspopup="dialog" {...hold}>
          <UserIcon />
          You
        </Link>
      </nav>
      <QuickMenu
        open={menu}
        onClose={() => setMenu(false)}
        title="You"
        actions={[
          { label: 'Your profile', onSelect: () => void navigate({ to: '/profile' }) },
          { label: 'Kept posts', onSelect: () => void navigate({ to: '/profile', search: { tab: 'kept' } }) },
          { label: 'Your journal', onSelect: () => void navigate({ to: '/journal' }) },
          { label: 'Settings', onSelect: () => void navigate({ to: '/settings' }) },
          {
            label: 'Sign out',
            danger: true,
            onSelect: async () => {
              try {
                await signOut();
                router.history.push('/auth/login');
              } catch (e) {
                say(describeError(e));
              }
            },
          },
        ]}
      />
    </header>
  );
}
