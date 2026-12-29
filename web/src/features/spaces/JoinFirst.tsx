import { useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { useCreate } from '@/features/create/createStore';
import { Button, EmptyPage, Waiting } from '@/ui';
import { SpaceBadge } from './SpaceBadge';
import { ready } from './SpaceChoice';

/**
 * Posts and rooms need a space. Someone who isn't in one that's open yet picks one here first, then carries on with
 * it chosen; anyone else goes straight to `children`. What they came to share stays put meanwhile.
 */
export function JoinFirst({ close, children }: { close: () => void; children: (joined: string | null) => ReactNode }) {
  const navigate = useNavigate();
  const previewJoin = useCreate((s) => s.previewJoin);
  const startSpace = useCreate((s) => s.startSpace);
  const [joined, setJoined] = useState<string | null>(null);
  const mine = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const needed = !!mine.data && !mine.data.some(ready);
  const found = useQuery({ queryKey: ['spaces', 'for-you'], queryFn: api.spacesForYou, enabled: needed });
  if (mine.isPending) return <Waiting as="list" n={3} />;
  if (!needed) return children(joined);
  const open = (found.data ?? []).filter((s) => ready(s) && !s.private).slice(0, 5);
  const findMore = () => {
    close();
    void navigate({ to: '/spaces' });
  };
  return (
    <div>
      <EmptyPage art="friends" line="Join a space first" />
      {found.isLoading ? <Waiting as="list" n={3} /> : null}
      <ul className="m-0 mt-1 grid list-none grid-cols-1 gap-2.5 p-0">
        {open.map((s) => (
          <li
            key={s.id}
            className="flex min-w-0 items-center gap-3 rounded-[18px] border-[1.5px] border-ink bg-paper p-3 shadow-[2px_2px_0_var(--color-shadow)]"
          >
            <SpaceBadge space={s} size={44} />
            <span className="min-w-0 flex-1">
              <b className="block leading-tight">{s.title}</b>
              <span className="mt-0.5 line-clamp-2 text-[14px] leading-snug text-muted">{s.about}</span>
            </span>
            <Button
              className="!min-h-11 !px-4 text-[15px]"
              aria-label={`Join ${s.title}`}
              onClick={() => previewJoin(s, () => setJoined(s.id))}
            >
              Join
            </Button>
          </li>
        ))}
      </ul>
      {found.isLoading ? null : (
        <div className="mt-4 flex flex-wrap justify-center gap-2.5">
          <Button variant={open.length ? 'quiet' : 'primary'} onClick={findMore}>
            {open.length ? 'See all spaces' : 'Find a space'}
          </Button>
          {open.length ? null : (
            <Button
              variant="secondary"
              onClick={() => {
                close();
                startSpace();
              }}
            >
              Start a space
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
