import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { env } from '@/lib/env';
import { useCreate } from '@/features/create/createStore';
import { glyph, Tile } from '@/features/create/StartSheet';
import { Avatar, Button, DidNotLoad, Sheet, useToast, Waiting } from '@/ui';
import { shareRoom, spaced } from '@/features/rooms/RoomCode';
import { spaceError } from './messages';
import { shareLink, sharePage } from './sharePage';

/**
 * Bring someone in: friends to a room or a space (the ones not in it yet), or anyone who isn't on Niamind,
 * with a link or, for a space and Niamind itself, a letter.
 */
export function InviteSheet() {
  const { inviteFor, inviteRoom: room, closeInvite } = useCreate();
  const slug = inviteFor || null; // '' is Niamind itself
  const known = !!room || !!slug; // there are friends to pick from
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const {
    data: friends,
    error,
    refetch,
  } = useQuery({
    queryKey: ['spaces', 'to-invite', room?.id ?? slug],
    queryFn: () => (room ? api.toInviteToRoom(room.id) : api.toInvite(slug!)),
    enabled: !!room || !!slug,
    staleTime: 0,
  });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces, enabled: !!slug });
  const [picked, setPicked] = useState<string[]>([]);
  const close = () => {
    setPicked([]);
    closeInvite();
  };
  const share = async () => {
    try {
      const how = room
        ? await shareRoom(room)
        : slug
          ? await sharePage({ id: slug, title: spaces.find((s) => s.id === slug)?.title ?? 'A space' })
          : await shareLink('Niamind', env.siteUrl);
      if (how === 'copied') say('Link copied.');
      if (how !== 'cancelled' && !room?.code) close(); // a private room: its code still to pass on
    } catch {
      say('Could not share just now.');
    }
  };
  return (
    <Sheet
      open={!!room || inviteFor !== null}
      onClose={close}
      title={room ? 'Invite to this room' : slug ? 'Invite friends' : 'Invite someone'}
    >
      {known && !friends && error ? <DidNotLoad error={error} again={refetch} /> : null}
      {known && !friends && !error ? <Waiting as="list" n={2} /> : null}
      {friends?.length ? (
        <>
          <div className="flex flex-col">
            {friends.map((f) => {
              const on = picked.includes(f.id);
              return (
                <label key={f.id} className="nm-line flex min-h-14 items-center gap-3 py-1.5">
                  <Avatar a={f.avatar} size={40} />
                  <span className="min-w-0 flex-1 truncate text-[17px] font-bold">{f.name}</span>
                  <input
                    type="checkbox"
                    className="size-6 accent-teal"
                    checked={on}
                    onChange={() => setPicked((p) => (on ? p.filter((x) => x !== f.id) : [...p, f.id]))}
                  />
                </label>
              );
            })}
          </div>
          <Button
            className="mt-4 w-full"
            disabled={picked.length === 0}
            onClick={async () => {
              try {
                const n = await (room ? api.inviteToRoom(room.id, picked) : api.inviteToSpace(slug!, picked));
                await qc.invalidateQueries({ queryKey: ['spaces'] });
                say(n === 1 ? 'Invite sent.' : `${n} invites sent.`);
                close();
              } catch (e) {
                say(spaceError(e));
              }
            }}
          >
            Send {picked.length ? picked.length : ''} {picked.length === 1 ? 'invite' : 'invites'}
          </Button>
          <h3 className="nm-heading mb-1 mt-6">Someone not on Niamind</h3>
        </>
      ) : null}
      <div className="flex flex-col">
        {room ? null : (
          <Tile
            bg="bg-peach"
            title="Write them a letter"
            sub="By link or email"
            icon={glyph('M3 6h18v12H3zM3 7l9 7 9-7')}
            onClick={() => {
              close();
              void navigate({ to: '/letters/new', search: { to: 'new', ...(slug ? { space: slug } : {}) } });
            }}
          />
        )}
        <Tile
          bg="bg-mint"
          title="Share a link"
          sub={
            room?.code
              ? 'They’ll need the code too'
              : room
                ? 'It works until the room ends'
                : slug
                  ? 'To this space’s page'
                  : 'To niamind.com'
          }
          icon={glyph('M12 15V4M8 8l4-4 4 4M5 13v6h14v-6')}
          onClick={() => void share()}
        />
        {room?.code ? (
          <div className="flex min-h-14 items-center justify-between gap-3 py-1.5">
            <p className="m-0 whitespace-nowrap text-2xl font-extrabold tabular-nums tracking-[0.08em]">
              <span className="sr-only">The code: </span>
              {spaced(room.code)}
            </p>
            <Button
              variant="secondary"
              className="flex-none whitespace-nowrap !px-4"
              onClick={() =>
                void navigator.clipboard
                  .writeText(room.code!)
                  .then(() => say('Code copied.'))
                  .catch(() => say('Could not copy it. You can type it instead.'))
              }
            >
              Copy code
            </Button>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
