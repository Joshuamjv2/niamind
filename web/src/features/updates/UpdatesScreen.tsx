import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, clock, errorCode, qk, type Update } from '@/data/api';
import { NO_LINES } from '@/features/spaces/messages';
import { SEND_LINES } from '@/features/feed/sendLines';
import { PushRow } from '@/features/push/PushRow';
import { BackIcon } from '@/app/shell/icons';
import { emojiApi } from '@/data/api/emojis';
import { describeError } from '@/features/auth/messages';
import { EmojiPicture } from '@/features/emoji/Emojied';
import { useEmojiSheet, useMade, useRefreshEmojis } from '@/features/emoji/data';
import { spoken } from '@/features/emoji/text';
import { DidNotLoad, EmptyPage, Waiting, useToast } from '@/ui';

/** Everything under the bell, newest first: Today, then Earlier. Opening it clears the dot. */
export function UpdatesScreen() {
  const qc = useQueryClient();
  const { data: items, isPending, isError, error, refetch } = useQuery({ queryKey: qk.updates, queryFn: api.updates });
  useEffect(() => {
    if (!items) return;
    void api.seenUpdates().then(() => qc.setQueryData(qk.updatesNew, false));
  }, [items, qc]);

  const today = new Date().toDateString();
  const groups = [
    { title: 'Today', list: (items ?? []).filter((u) => new Date(u.at).toDateString() === today) },
    { title: 'Earlier', list: (items ?? []).filter((u) => new Date(u.at).toDateString() !== today) },
  ].filter((g) => g.list.length);

  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pb-2.5 pt-3.5 md:min-h-12">
        <Link to="/" aria-label="Back to Home" className="-ml-2 grid size-11 flex-none place-items-center text-ink">
          <BackIcon />
        </Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Updates</h1>
      </header>
      <PushRow />
      {isPending ? <Waiting as="list" n={4} className="mt-3" /> : null}
      {isError ? <DidNotLoad error={error} again={refetch} /> : null}
      {items && !items.length ? <EmptyPage art="quiet" line="All quiet" /> : null}
      {groups.map((g) => (
        <section key={g.title} aria-labelledby={`up-${g.title}`} className="mt-3">
          <h2 id={`up-${g.title}`} className="nm-heading">
            {g.title}
          </h2>
          <ul className="m-0 mt-1 list-none p-0">
            {g.list.map((u) => (
              <Row key={u.id} u={u} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** `go` makes the link: the whole row (no label), or a button with `label` under the words */
type Said = {
  mark: string;
  bg: string;
  line: string;
  sub?: string;
  label?: string;
  go?: (props: { className: string; children?: ReactNode; 'aria-label'?: string }) => ReactNode;
};

function said(u: Update): Said {
  const d = u.data;
  const space = d.space ?? '';
  const title = d.title ?? 'a space';
  switch (u.kind) {
    case 'letter':
      return {
        mark: '✉',
        bg: 'var(--color-peach)',
        line: d.who ? `A letter from ${d.who} is here` : 'A letter is here',
        go: (p) => <Link to="/circle" {...p} />,
      };
    case 'letter_arrived':
      return {
        mark: '✉',
        bg: 'var(--color-mint)',
        line: d.who ? `Your letter to ${d.who} arrived` : 'Your letter arrived',
        go: (p) => <Link to="/circle" {...p} />,
      };
    case 'post_sent':
      return {
        mark: (d.who ?? '?')[0]!.toUpperCase(),
        bg: 'var(--color-mustard)',
        line: `${d.who ?? 'A friend'} sent you a post`,
        sub: d.line ? SEND_LINES[d.line] : undefined,
        go: d.send ? (p) => <Link to="/sent/$id" params={{ id: d.send! }} {...p} /> : undefined,
      };
    case 'friend_request':
      return {
        mark: (d.who ?? '?')[0]!.toUpperCase(),
        bg: 'var(--color-mint)',
        line: `${d.who ?? 'Someone'} asked to be friends`,
        sub: d.letter ? 'Joined from your letter' : d.via ? `From ${d.via}` : undefined,
        go: (p) => <Link to="/circle" {...p} />,
      };
    case 'friend_yes':
      return {
        mark: (d.who ?? '?')[0]!.toUpperCase(),
        bg: 'var(--color-mint)',
        line: `You and ${d.who ?? 'someone'} are friends now`,
        sub: d.letter ? 'Joined from your letter' : undefined,
        label: 'Write a letter',
        go: d.person ? (p) => <Link to="/letters/new" search={{ to: d.person! } as never} {...p} /> : undefined,
      };
    case 'space_invite':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-mustard)',
        line: `${d.who ?? 'A friend'} invited you to ${title}`,
        label: `See ${title}`,
        go: (p) => <Link to="/space/$slug" params={{ slug: space }} {...p} />,
      };
    case 'space_opened':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-mint)',
        line: `${title} is ${d.gathering ? 'approved' : 'open'}`,
        sub: d.gathering ? 'It opens when a few more people join' : 'Posts and rooms are open',
        label: `Go to ${title}`,
        go: (p) => <Link to="/out-there" search={{ space } as never} {...p} />,
      };
    case 'space_declined':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-lavender)',
        line: `${title} wasn’t approved`,
        sub: d.reason ? NO_LINES[d.reason] : undefined,
        label: 'See why',
        go: (p) => <Link to="/spaces" {...p} />,
      };
    case 'space_asked':
      return {
        mark: (d.who ?? '?')[0]!.toUpperCase(),
        bg: 'var(--color-butter)',
        line: `${d.who ?? 'Someone'} wants to start ${title}`,
        label: 'Have a look',
        go: (p) => <Link to="/team/$part" params={{ part: 'approve' }} {...p} />,
      };
    case 'space_name_asked':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-butter)',
        line: `${d.who ?? 'Someone'} wants to rename ${title}`,
        sub: `To ${d.name ?? ''}`,
        label: 'Have a look',
        go: (p) => <Link to="/team/$part" params={{ part: 'approve' }} {...p} />,
      };
    case 'space_renamed':
      return {
        mark: (d.name ?? title)[0]!.toUpperCase(),
        bg: 'var(--color-mint)',
        line: `${title} is now ${d.name ?? ''}`,
        label: 'Have a look',
        go: (p) => <Link to="/out-there" search={{ space } as never} {...p} />,
      };
    case 'space_name_no':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-lavender)',
        line: `“${d.name ?? ''}” wasn’t approved`,
        sub: `It’s still called ${title}`,
        label: `Go to ${title}`,
        go: (p) => <Link to="/out-there" search={{ space } as never} {...p} />,
      };
    case 'space_ask':
      return {
        mark: (d.who ?? '?')[0]!.toUpperCase(),
        bg: 'var(--color-butter)',
        line: `${d.who ?? 'Someone'}${d.more ? ' and others' : ''} asked to join ${title}`,
        label: 'Have a look',
        go: (p) => <Link to="/out-there" search={{ space } as never} {...p} />,
      };
    case 'space_let_in':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-mint)',
        line: `You’re in ${title}`,
        label: `Go to ${title}`,
        go: (p) => <Link to="/out-there" search={{ space } as never} {...p} />,
      };
    case 'space_not_now':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-lavender)',
        line: `${title}: not just now`,
        sub: 'You can ask again in a few days',
      };
    case 'asked_back':
      return {
        mark: (d.who ?? '?')[0]!.toUpperCase(),
        bg: 'var(--color-peach)',
        line: `${d.who ?? 'Someone'} asked to come back to ${title}`,
        label: `See ${title}`,
        go: (p) => <Link to="/out-there" search={{ space } as never} {...p} />,
      };
    case 'removed':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-lavender)',
        line: `You were removed from ${title}`,
        label: `See ${title}`,
        go: (p) => <Link to="/space/$slug" params={{ slug: space }} {...p} />,
      };
    case 'let_back':
      return {
        mark: title[0]!.toUpperCase(),
        bg: 'var(--color-lavender)',
        line: `The keepers of ${title} let you back in`,
        label: `Go to ${title}`,
        go: (p) => <Link to="/space/$slug" params={{ slug: space }} {...p} />,
      };
    case 'room_invite':
      return {
        mark: '◷',
        bg: 'var(--color-peach)',
        line: `${d.who ?? 'A friend'} invited you to a room`,
        sub: d.starts_at ? `${title} · ${clock(d.starts_at)}` : title,
        label: 'See the room',
        go: d.room ? (p) => <Link to="/rooms/$id" params={{ id: d.room! }} {...p} /> : undefined,
      };
    case 'room_soon':
    case 'room_open':
    case 'room_moved':
      return {
        mark: '◷',
        bg: u.kind === 'room_open' ? 'var(--color-mint)' : 'var(--color-butter)',
        line:
          u.kind === 'room_open'
            ? `${title} is open`
            : `${title} ${u.kind === 'room_soon' ? 'starts' : 'is now'} ${d.starts_at ? (u.kind === 'room_soon' ? `at ${clock(d.starts_at)}` : clock(d.starts_at)) : 'soon'}`,
        label: u.kind === 'room_open' ? 'Go in' : 'See the room',
        go: d.room ? (p) => <Link to="/rooms/$id" params={{ id: d.room! }} {...p} /> : undefined,
      };
    case 'room_skip':
      return { mark: '◷', bg: 'var(--color-lavender)', line: `${title} isn’t on this week` };
    case 'room_off':
      return { mark: '◷', bg: 'var(--color-lavender)', line: `${title} was cancelled` };
    case 'report_handled':
      return {
        mark: '✓',
        bg: 'var(--color-butter)',
        line: 'Your report was looked at',
        sub: 'Thank you for telling us',
      };
    case 'post_back':
    case 'comment_back':
      return {
        mark: '↺',
        bg: 'var(--color-mint)',
        line: u.kind === 'post_back' ? 'Your post is back up' : 'Your comment is back up',
        go: d.post ? (p) => <Link to="/posts/$id" params={{ id: d.post! }} {...p} /> : undefined,
      };
    default:
      return { mark: '•', bg: 'var(--color-sand)', line: 'Something happened' };
  }
}

function when(iso: string) {
  const t = new Date(iso);
  const mins = Math.round((Date.now() - t.getTime()) / 60000);
  if (t.toDateString() === new Date().toDateString())
    return mins < 60 ? `${Math.max(1, mins)} min` : `${Math.round(mins / 60)} h`;
  return t.toLocaleDateString(undefined, mins < 7 * 1440 ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
}

function Row({ u }: { u: Update }) {
  if (u.kind === 'emoji_sent' && u.data.emoji) return <EmojiRow u={u} code={u.data.emoji} />;
  const s = said(u);
  return (
    <Line
      u={u}
      line={s.line}
      sub={s.sub}
      mark={
        <span
          aria-hidden="true"
          className="grid size-11 flex-none place-items-center rounded-full border-[1.5px] border-ink font-display font-extrabold"
          style={{ background: s.bg }}
        >
          {s.mark}
        </span>
      }
    >
      {s.go && s.label
        ? s.go({ className: `${pill} no-underline`, children: s.label })
        : s.go
          ? s.go({ className: 'absolute inset-0', 'aria-label': s.line })
          : null}
    </Line>
  );
}

const pill =
  'mt-2 inline-flex min-h-10 items-center rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-extrabold text-ink';

function Line({
  u,
  mark,
  line,
  sub,
  children,
}: {
  u: Update;
  mark: ReactNode;
  line: string;
  sub?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <li className="relative flex gap-3 border-b-[1.5px] border-dashed border-line py-3.5 pl-3.5 pr-1">
      {u.new ? <span aria-label="New" className="absolute left-0 top-5 size-2 rounded-full bg-rust" /> : null}
      {mark}
      <div className="min-w-0 flex-1">
        <p className={['m-0 leading-snug', u.new ? 'font-extrabold' : 'font-semibold'].join(' ')}>{line}</p>
        {sub ? <p className="nm-muted m-0 mt-0.5 text-[14px]">{sub}</p> : null}
        {children}
      </div>
      <span className="nm-muted flex-none text-[13px]">{when(u.at)}</span>
    </li>
  );
}

/** One a friend sent: add it from here, or tap its picture for the rest. */
function EmojiRow({ u, code }: { u: Update; code: string }) {
  const e = useMade(code);
  const open = useEmojiSheet((s) => s.openMade);
  const refresh = useRefreshEmojis();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const name = spoken(e?.name ?? u.data.name ?? 'emoji');
  return (
    <Line
      u={u}
      line={`${u.data.who ?? 'A friend'} sent you an emoji`}
      sub={name}
      mark={
        <button
          type="button"
          aria-label={`The emoji ${name}`}
          disabled={!e}
          onClick={() => open(code)}
          className="size-11 flex-none self-start bg-transparent p-0"
        >
          {e ? <EmojiPicture url={e.url} name="" className="size-11" /> : null}
        </button>
      }
    >
      {e?.saved ? (
        <p className="nm-muted m-0 mt-1.5 text-sm font-bold">In your emojis</p>
      ) : e ? (
        <button
          type="button"
          disabled={busy}
          className={pill}
          onClick={async () => {
            setBusy(true);
            try {
              await emojiApi.save(code);
              await refresh(code);
              say('Added to your emojis.');
            } catch (err) {
              say(
                ['library_full', 'not_found'].includes(errorCode(err))
                  ? describeError(err)
                  : 'That did not work. Try again.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          Add to my emojis
        </button>
      ) : null}
    </Line>
  );
}
