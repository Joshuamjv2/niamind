import type { ReactNode } from 'react';
import { useAuth } from '@/features/auth/store';
import { myFace } from '@/features/face/myFace';
import { useRoomUi, type ComposeStart } from '@/features/rooms/roomStore';
import { Avatar } from '@/ui';

const KINDS: { k: ComposeStart; label: string; icon: ReactNode }[] = [
  { k: 'words', label: 'Words', icon: <path d="M5 6h14M12 6v13" /> },
  {
    k: 'photo',
    label: 'Photo',
    icon: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <circle cx="9" cy="10" r="1.6" />
        <path d="M21 16l-5-5-8 8" />
      </>
    ),
  },
  {
    k: 'voice',
    label: 'Voice',
    icon: (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
      </>
    ),
  },
  { k: 'list', label: 'List', icon: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /> },
];

/** A space (or all of yours) with no posts yet: a card that's ready to write on. */
export function FirstPost({ spaceId }: { spaceId?: string | undefined }) {
  const compose = useRoomUi((s) => s.compose);
  const user = useAuth((s) => s.user);
  const start = (k: ComposeStart) => compose(spaceId ?? null, undefined, k);
  return (
    <section
      aria-label="No posts yet"
      className="mt-3 rounded-[20px] border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]"
    >
      <button
        type="button"
        onClick={() => start('words')}
        className="flex min-h-12 w-full items-center gap-3 bg-transparent p-0 text-left text-[18px] text-muted"
      >
        <Avatar a={myFace(user)} size={44} />
        Say the first thing…
      </button>
      <div className="mt-3.5 flex justify-around border-t border-dashed border-line pt-3.5">
        {KINDS.map((x) => (
          <button
            key={x.k}
            type="button"
            onClick={() => start(x.k)}
            className="grid min-w-16 justify-items-center gap-1.5 bg-transparent p-0 text-[13px] font-bold text-ink"
          >
            <span className="grid size-11 place-items-center rounded-full border-[1.5px] border-ink bg-cream">
              <svg
                aria-hidden="true"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {x.icon}
              </svg>
            </span>
            {x.label}
          </button>
        ))}
      </div>
    </section>
  );
}
