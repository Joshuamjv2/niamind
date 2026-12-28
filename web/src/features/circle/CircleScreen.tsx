import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { useState } from 'react';
import {
  Avatar,
  DidNotLoad,
  Dot,
  emptyLink,
  EmptyPage,
  FoldSection,
  Hint,
  PersonName,
  Sheet,
  useToast,
  Waiting,
} from '@/ui';
import { StampRow } from '@/features/letters/StampRow';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { RequestCard } from './RequestCard';
import { letterLinks, letterLinksKey } from '@/data/api/letterLinks';
import { SendLink } from '@/features/letters/LinkSheet';

export function CircleScreen() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const openPerson = usePersonSheet((s) => s.open);
  const { data: circle, error: noCircle, refetch: askCircle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const got = useQuery({ queryKey: qk.letters, queryFn: api.letters });
  const { data: letters = [], isPending: lettersComing } = got;
  // letters to you live here; ones you sent only while they're on their way (or if one came back)
  const received = letters.filter((l) => l.dir === 'in');
  // the server already drops arrived ones; this also keeps an older server's answer honest
  const onTheWay = letters.filter((l) => l.dir === 'out' && l.status !== 'delivered');
  const { data: links = [] } = useQuery({ queryKey: letterLinksKey, queryFn: letterLinks.mine });
  const [linkId, setLinkId] = useState<string | null>(null);
  const link = links.find((x) => x.id === linkId);
  const [showWay, setShowWay] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.circle });
  const accept = useMutation({
    mutationFn: api.acceptRequest,
    onSuccess: () => {
      refresh();
      say('Added to your circle.');
    },
  });
  const decline = useMutation({ mutationFn: api.declineRequest, onSuccess: refresh });

  return (
    <div>
      <div className="mt-4 flex items-end justify-between gap-3 md:min-h-12 md:items-center">
        <h1 className="m-0 font-display text-[25px] font-bold tracking-tight">Your circle</h1>
        <Link
          to="/letters/new"
          search={{}}
          className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]"
        >
          Write a letter
        </Link>
      </div>
      <Hint id="circle" className="mt-2 text-muted">
        Letters travel only between friends. No messages, no counts.
      </Hint>
      <div className="mt-4">
        <StampRow />
      </div>
      <Link
        to="/journal"
        search={{ tab: 'album' }}
        className="mt-3 flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-butter p-3 text-ink no-underline"
      >
        <svg
          aria-hidden="true"
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="M21 16l-5-5-8 8" />
        </svg>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">Your album</span>
          <span className="block text-sm text-muted">Photos your friends can see</span>
        </span>
        <span aria-hidden="true" className="text-xl">
          ›
        </span>
      </Link>

      {circle && circle.requests.length > 0 ? (
        <FoldSection title="Asking to be friends">
          {circle.requests.map((r) => (
            <RequestCard key={r.id} r={r} onAccept={() => accept.mutate(r.id)} onDecline={() => decline.mutate(r.id)} />
          ))}
        </FoldSection>
      ) : null}

      {onTheWay.length ? (
        <button
          type="button"
          onClick={() => setShowWay(true)}
          className="mt-3 flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="5.5" width="18" height="13" rx="2" />
            <path d="M3.5 7l8.5 6 8.5-6" />
          </svg>
          {onTheWay.length === 1 ? '1 letter on its way' : `${onTheWay.length} letters on their way`}
        </button>
      ) : null}
      <Sheet open={showWay} onClose={() => setShowWay(false)} title="On their way">
        <p className="m-0 text-[15px] leading-snug text-muted">
          These haven’t arrived yet. When a letter arrives, it’s theirs, so it disappears from here.
        </p>
        {onTheWay.map((l) => (
          <Link
            key={l.id}
            to="/letters/$id"
            params={{ id: l.id }}
            onClick={() => setShowWay(false)}
            className="mt-2 flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-ink no-underline"
          >
            <Avatar a={l.person.avatar} />
            <span className="min-w-0 flex-1">
              <span className="block font-bold">To {l.person.name}</span>
              <span
                className={['block text-sm', l.status === 'returned' ? 'font-bold text-rust-deep' : 'text-muted'].join(
                  ' ',
                )}
              >
                {l.when}
              </span>
            </span>
          </Link>
        ))}
      </Sheet>

      {links.map((x) => (
        <button
          key={x.id}
          type="button"
          onClick={() => setLinkId(x.id)}
          className="mt-3 flex min-h-14 w-full items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3 text-left text-ink"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-bold">Sealed for {x.name}</span>
            <span className="block text-sm text-muted">
              Link works until {new Date(x.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
            </span>
          </span>
          <span aria-hidden="true" className="text-xl">
            ›
          </span>
        </button>
      ))}
      <Sheet open={!!link} onClose={() => setLinkId(null)} title={link ? `Sealed for ${link.name}` : ''}>
        {link ? <SendLink key={link.id} link={link} onGone={() => setLinkId(null)} /> : null}
      </Sheet>

      <FoldSection title="Letters">
        {received.length === 0 ? (
          got.error ? (
            <DidNotLoad error={got.error} again={got.refetch} className="mt-2" />
          ) : lettersComing || !circle ? (
            <Waiting as="list" n={2} className="mt-2" />
          ) : circle.friends.length ? (
            <EmptyPage art="letter" line="Write to someone you miss">
              <Link to="/letters/new" search={{}} className={emptyLink}>
                Write a letter
              </Link>
            </EmptyPage>
          ) : (
            <EmptyPage art="letter" line="Your letters land here" />
          )
        ) : null}
        {received.map((l) => {
          const unread = !l.opened;
          return (
            <Link
              key={l.id}
              to="/letters/$id"
              params={{ id: l.id }}
              className="mt-2 flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3"
            >
              <Avatar a={l.person.avatar} />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">From {l.person.name}</span>
                <span className="block text-sm text-muted">{l.when}</span>
              </span>
              {unread ? <Dot label="Unread" /> : null}
            </Link>
          );
        })}
      </FoldSection>

      <FoldSection title="Friends">
        {circle ? null : noCircle ? (
          <DidNotLoad error={noCircle} again={askCircle} className="mt-1" />
        ) : (
          <Waiting as="list" className="mt-1" />
        )}
        {circle && circle.friends.length === 0 ? (
          <EmptyPage art="friends" line="Your people go here">
            <Link to="/out-there" search={{}} className={emptyLink}>
              Go to your spaces
            </Link>
          </EmptyPage>
        ) : null}
        <ul className="m-0 grid list-none gap-2 p-0">
          {circle?.friends.map((f) => (
            <li key={f.id} className="flex items-center gap-3">
              <button
                type="button"
                aria-label={`About ${f.name}`}
                onClick={() => openPerson(f.id)}
                className="flex min-h-11 flex-1 items-center gap-3 bg-transparent p-0 text-left"
              >
                <Avatar a={f.avatar} label={f.name} />
                <span className="font-bold">
                  <PersonName p={f} />
                </span>
              </button>
              <Link
                to="/people/$id"
                params={{ id: f.id }}
                aria-label={`${f.name}’s profile`}
                className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold"
              >
                Profile
              </Link>
              <Link
                to="/letters/new"
                search={{ to: f.id }}
                className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold"
              >
                Write
              </Link>
            </li>
          ))}
        </ul>
        {circle && circle.asked.length > 0 ? (
          <p className="mb-0 mt-3 text-sm text-muted">
            Waiting to hear back from {circle.asked.map((p) => p.name).join(', ')}.
          </p>
        ) : null}
      </FoldSection>
    </div>
  );
}
