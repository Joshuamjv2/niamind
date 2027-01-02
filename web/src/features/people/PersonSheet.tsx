import { useState } from 'react';
import { RemoveFromRoom } from '@/features/rooms/RoomDoor';
import { useSafety } from '@/features/safety/safetyStore';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk, type Relation } from '@/data/api';
import { albumKey } from '@/data/api/album';
import { Button, FaceButton, PersonName, Sheet, useToast, Waiting } from '@/ui';
import { MyFaceButton } from '@/features/face/FaceEditor';
import { usePersonSheet } from './personSheetStore';

const said: Record<Exclude<Relation, 'me'>, string> = {
  friends: 'In your circle. You can write to each other.',
  asked: 'You asked to be friends. Waiting to hear back.',
  asking: 'They asked to be friends with you.',
  none: '',
};

/** Someone you share a space with: who they are to you, and one gentle action. No counts, no follower numbers. */
export function PersonSheet() {
  const { id, from, close: shut } = usePersonSheet();
  const [removing, setRemoving] = useState(false);
  const [parting, setParting] = useState(false);
  const close = () => {
    setRemoving(false);
    setParting(false);
    shut();
  };
  const { openReport, openBlock } = useSafety();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: card, isPending } = useQuery({
    queryKey: ['person', id],
    queryFn: () => api.personCard(id!),
    enabled: !!id,
  });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['person', id] });
    void qc.invalidateQueries({ queryKey: qk.circle });
  };
  const ask = useMutation({
    mutationFn: () => api.askFriend(id!),
    onSuccess: (r) => {
      done();
      say(r === 'friends' ? 'You are friends now.' : 'Asked. They will see it in their circle.');
    },
    onError: (e) =>
      say(errorCode(e) === 'forbidden' ? 'You can ask people you share a space with.' : 'Could not ask right now.'),
  });
  const accept = useMutation({
    mutationFn: () => api.acceptRequest(card!.requestId!),
    onSuccess: () => {
      done();
      say('Added to your circle.');
    },
  });
  const part = useMutation({
    mutationFn: () => api.unfriend(id!),
    onSuccess: () => {
      done();
      void qc.invalidateQueries({ queryKey: albumKey(id!) });
      close();
      say('You’re not friends any more.');
    },
    onError: () => say('That did not work. Try again.'),
  });

  const p = card?.person;
  const remove = from ? (
    <button
      type="button"
      onClick={() => setRemoving(true)}
      className="ml-auto block min-h-11 bg-transparent p-0 text-sm font-bold text-rust-deep"
    >
      Remove from room
    </button>
  ) : null;
  return (
    <Sheet
      open={!!id}
      onClose={close}
      title={
        removing && from
          ? `Remove ${from.name} from this room?`
          : parting && p
            ? `Unfriend ${p.name}?`
            : p
              ? p.name
              : (from?.name ?? 'Someone')
      }
    >
      {removing && from && id ? (
        <RemoveFromRoom id={id} from={from} onCancel={() => setRemoving(false)} done={close} />
      ) : parting && p ? (
        <div>
          <p className="m-0 text-[15px] leading-relaxed">
            You won’t be able to write to each other or see each other’s albums. {p.name} won’t be told.
          </p>
          <div className="mt-4 flex gap-2.5">
            <Button variant="secondary" className="flex-1" onClick={() => setParting(false)}>
              Cancel
            </Button>
            <Button className="flex-1 !bg-rust-deep" disabled={part.isPending} onClick={() => part.mutate()}>
              Unfriend
            </Button>
          </div>
        </div>
      ) : (
        <>
          {isPending ? <Waiting as="list" n={1} /> : null}
          {!isPending && !card ? (
            from ? (
              remove
            ) : (
              <p className="m-0">You can see people you share a space with.</p>
            )
          ) : null}
          {card && p ? (
            <div>
              <div className="flex items-center gap-3">
                {card.relation === 'me' ? (
                  <MyFaceButton size={56} />
                ) : (
                  <FaceButton a={p.avatar} label={p.name} size={56} />
                )}
                <div className="min-w-0">
                  <p className="m-0 text-lg font-bold">
                    <PersonName p={p} />
                  </p>
                  <p className="nm-muted m-0 text-sm">{p.handle}</p>
                  {card.email ? <p className="nm-muted m-0 text-sm">{card.email}</p> : null}
                </div>
              </div>
              {card.shared.length ? (
                <p className="mb-0 mt-3 text-[15px]">You are both in {card.shared.join(', ')}.</p>
              ) : null}
              {card.relation !== 'me' && said[card.relation] ? (
                <p className="nm-muted mb-0 mt-1 text-sm">{said[card.relation]}</p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {card.relation === 'none' ? (
                  <Button disabled={ask.isPending} onClick={() => ask.mutate()}>
                    Ask to be friends
                  </Button>
                ) : null}
                {card.relation === 'asking' ? (
                  <Button disabled={accept.isPending} onClick={() => accept.mutate()}>
                    Accept
                  </Button>
                ) : null}
                {card.relation === 'friends' ? (
                  <>
                    <Link
                      to="/letters/new"
                      search={{ to: p.id }}
                      onClick={close}
                      className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white no-underline"
                    >
                      Write a letter
                    </Link>
                    <Link
                      to="/people/$id"
                      params={{ id: p.id }}
                      onClick={close}
                      className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-5 text-[15px] font-bold text-ink no-underline"
                    >
                      Profile
                    </Link>
                  </>
                ) : null}
                {card.relation === 'me' ? (
                  <>
                    <Link
                      to="/profile"
                      onClick={close}
                      className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white no-underline"
                    >
                      Your profile
                    </Link>
                    <Link
                      to="/journal"
                      search={{ tab: 'album' }}
                      onClick={close}
                      className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-5 text-[15px] font-bold text-ink no-underline"
                    >
                      Your album
                    </Link>
                  </>
                ) : null}
              </div>
              {card.relation !== 'me' ? (
                <p className="m-0 mt-4 flex gap-5 text-sm">
                  {card.relation === 'friends' ? (
                    <button
                      type="button"
                      className="min-h-11 bg-transparent p-0 font-bold text-muted"
                      onClick={() => setParting(true)}
                    >
                      Unfriend
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="min-h-11 bg-transparent p-0 font-bold text-muted"
                    onClick={() => openReport({ kind: 'person', id: p.id, about: { id: p.id, name: p.name } })}
                  >
                    Report
                  </button>
                  <button
                    type="button"
                    className="min-h-11 bg-transparent p-0 font-bold text-muted"
                    onClick={() => openBlock({ id: p.id, name: p.name })}
                  >
                    Block
                  </button>
                  {remove}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </Sheet>
  );
}
