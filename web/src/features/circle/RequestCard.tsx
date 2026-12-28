import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk, type Circle, type SpaceRef } from '@/data/api';
import { Avatar, Button, DidNotLoad, PersonName, Sheet, Waiting } from '@/ui';
import { ChevronDown } from '@/app/shell/icons';
import { PostCard } from '@/features/feed/PostCard';

type Request = Circle['requests'][number];

/** "You share 3 spaces", or "4+" past four. */
export const sharedCount = (n: number) => `You share ${n > 4 ? '4+' : n} spaces`;
/** The same, as one line of words, for places that only mention the request. */
export const sharedLine = (r: Request) =>
  r.byLetter
    ? 'Joined from your letter'
    : r.spaces.length > 1
      ? sharedCount(r.spaces.length)
      : `You are both in ${r.spaces[0]?.title ?? r.via}`;

/** Someone asking to be friends: who, the spaces you share, then Not now and Accept underneath. */
export function RequestCard({ r, onAccept, onDecline }: { r: Request; onAccept: () => void; onDecline: () => void }) {
  const [open, setOpen] = useState(false);
  const [space, setSpace] = useState<SpaceRef | null>(null);
  const name = r.person.name;
  const link = 'min-h-9 bg-transparent p-0 text-left text-sm text-muted underline decoration-dotted underline-offset-2';
  return (
    <div className="mt-2 rounded-2xl border-[1.5px] border-ink bg-paper p-3">
      <div className="flex items-center gap-3">
        <Avatar a={r.person.avatar} label={name} />
        <div className="min-w-0 flex-1">
          <p className="m-0 font-bold">
            <PersonName p={r.person} />
          </p>
          {r.byLetter ? <p className="m-0 text-sm text-muted">Joined from your letter</p> : null}
          {!r.byLetter && r.spaces.length === 0 ? (
            <p className="m-0 text-sm text-muted">You are both in {r.via}</p>
          ) : null}
          {r.spaces.length === 1 ? (
            <button type="button" onClick={() => setSpace(r.spaces[0]!)} className={link}>
              You are both in {r.spaces[0]!.title}
            </button>
          ) : null}
          {r.spaces.length > 1 ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className={`${link} inline-flex items-center gap-1`}
            >
              {sharedCount(r.spaces.length)}
              <span aria-hidden="true" className={open ? 'rotate-180' : ''}>
                <ChevronDown />
              </span>
            </button>
          ) : null}
        </div>
      </div>
      {open ? (
        <ul
          aria-label={`Spaces you share with ${name}`}
          className="m-0 mt-2 list-none border-t border-dashed border-line p-0"
        >
          {r.spaces.map((s) => (
            <li key={s.id} className="border-b border-dashed border-line last:border-b-0">
              <button
                type="button"
                onClick={() => setSpace(s)}
                className="flex min-h-11 w-full items-center bg-transparent px-1 text-left text-[15px] font-semibold text-ink"
              >
                <span className="flex-1">{s.title}</span>
                <span aria-hidden="true" className="text-lg">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="quiet" aria-label={`Not now, ${name}`} onClick={onDecline}>
          Not now
        </Button>
        <Button aria-label={`Accept ${name}`} onClick={onAccept}>
          Accept
        </Button>
      </div>
      <TheirPosts r={r} space={space} onClose={() => setSpace(null)} />
    </div>
  );
}

/** Their posts in one space you share. Closing it brings you straight back to the request. */
function TheirPosts({ r, space, onClose }: { r: Request; space: SpaceRef | null; onClose: () => void }) {
  const {
    data: posts,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['person-posts', r.personId, space?.id],
    queryFn: () => api.personPosts(r.personId, undefined, space!.id),
    enabled: !!space,
  });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces, enabled: !!space });
  const name = r.person.name;
  return (
    <Sheet open={!!space} onClose={onClose} size="tall" title={space ? `${name} in ${space.title}` : ''}>
      {!space ? null : isPending ? (
        <Waiting as="posts" />
      ) : isError ? (
        <DidNotLoad error={error} again={refetch} className="" />
      ) : posts.length === 0 ? (
        <div>
          <p className="m-0 text-[16px] leading-snug">
            {name} hasn’t posted in {space.title} yet. Some people like to listen first.
          </p>
          <Link
            to="/space/$slug"
            params={{ slug: space.id }}
            className="mt-4 inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-5 text-[15px] font-bold text-ink no-underline"
          >
            See the space
          </Link>
        </div>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {posts.map((p) => (
              <li key={p.id}>
                <PostCard post={p} author={p.author} space={spaces.find((s) => s.id === p.spaceId)} />
              </li>
            ))}
          </ul>
          <Link
            to="/space/$slug"
            params={{ slug: space.id }}
            className="mt-4 inline-flex min-h-11 items-center text-[15px] font-bold text-ink underline"
          >
            See the whole space
          </Link>
        </>
      )}
    </Sheet>
  );
}
