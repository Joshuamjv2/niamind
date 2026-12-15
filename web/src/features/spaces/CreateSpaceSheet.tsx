import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, SPACE_MIN_MEMBERS, type Space } from '@/data/api';
import { Photo } from '@/features/media/Photo';
import { SpaceEditor, draftOf, type SpaceDraft } from './SpaceEditor';
import { SpaceBadge } from './SpaceBadge';
import { HouseRules } from './HouseRules';
import { SpacePhotos } from './SpacePhotos';
import { useAuth } from '@/features/auth/store';
import { Avatar, Button, Sheet, useToast, Hint } from '@/ui';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';

/** Start a space: a name, what it's about, how it looks, its house rules. It forms until enough people are in. */
export function CreateSpaceSheet() {
  const { createSpaceOpen, closeCreateSpace } = useCreate();
  return (
    <Sheet open={createSpaceOpen} onClose={closeCreateSpace} title="Start a space" size="tall">
      <CreateForm />
    </Sheet>
  );
}

const coverId = (d: SpaceDraft) => (d.cover && 'id' in d.cover ? d.cover.id : undefined);

function CreateForm() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const invite = useCreate((s) => s.invite);
  const team = useAuth((s) => !!s.user?.is_staff);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      {team ? (
        <p className="m-0 text-[15px] leading-snug text-muted">As the Niamind team, your space opens straight away. You don’t join it yourself; put someone in charge of it from the team page if you like.</p>
      ) : (
        <Hint id="create-space" className="text-[15px] leading-snug text-muted">A space opens once {SPACE_MIN_MEMBERS} people are in, so nobody walks into an empty room. Until then it’s forming, and people can join its waiting list.</Hint>
      )}
      <SpaceEditor
        initial={draftOf()}
        submitLabel="Start it"
        busy={busy}
        error={error}
        onSubmit={async (d) => {
          setError(null);
          setBusy(true);
          try {
            const cover = coverId(d);
            const id = await api.createSpace({ title: d.title, about: d.about, colour: d.colour, ...(d.mark ? { mark: d.mark } : {}), ...(cover ? { cover } : {}), rules: d.rules, ...(d.photos.length ? { photos: d.photos.map((p) => p.id) } : {}) });
            await qc.invalidateQueries({ queryKey: ['spaces'] });
            void qc.invalidateQueries({ queryKey: ['admin'] });
            if (team) {
              say(`${d.title.trim()} is open.`);
              useCreate.getState().closeCreateSpace();
              return;
            }
            say(`${d.title.trim()} is forming. It opens at ${SPACE_MIN_MEMBERS} people.`);
            void navigate({ to: '/spaces' });
            invite(id);
          } catch (err) {
            setError(spaceError(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

/** Its starter, a keeper or the team edits a space. The starter can delete it while it forms; the team, any time. */
export function EditSpaceSheet() {
  const { editFor, closeEdit } = useCreate();
  return (
    <Sheet open={!!editFor} onClose={closeEdit} title={editFor?.mine ? 'Edit your space' : `Edit ${editFor?.title ?? 'space'}`} size="tall">
      {editFor ? <EditForm key={editFor.id} space={editFor} done={closeEdit} /> : null}
    </Sheet>
  );
}

function EditForm({ space, done }: { space: Space; done: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const forming = space.status === 'forming';
  const canDelete = space.canDelete ?? (!!space.mine && forming);
  const initial = draftOf(space);

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteSpace(space.id);
      say(`${space.title} is deleted.`);
      done();
      void qc.invalidateQueries({ queryKey: ['spaces'] });
      void qc.invalidateQueries({ queryKey: ['admin'] });
      void qc.invalidateQueries({ queryKey: ['feed'] });
      void navigate({ to: '/spaces' });
    } catch (e) {
      setError(spaceError(e));
      setBusy(false);
    }
  };

  return (
    <SpaceEditor
      initial={initial}
      submitLabel="Save changes"
      busy={busy}
      error={error}
      onSubmit={async (d) => {
        setError(null);
        setBusy(true);
        try {
          const before = coverId(initial);
          const after = coverId(d);
          const photos = d.photos.map((p) => p.id);
          const photosChanged = photos.join() !== initial.photos.map((p) => p.id).join();
          await api.updateSpace(space.id, {
            title: d.title,
            about: d.about,
            colour: d.colour,
            mark: d.mark ?? (d.title.trim()[0] ?? 'S').toUpperCase(),
            rules: d.rules,
            ...(after !== before ? { cover: after ?? null } : {}),
            ...(photosChanged ? { photos } : {}),
          });
          // close as soon as it's saved; the lists catch up behind
          say('Saved.');
          done();
          void qc.invalidateQueries({ queryKey: ['spaces'] });
          void qc.invalidateQueries({ queryKey: ['admin'] });
        } catch (err) {
          setError(spaceError(err));
          setBusy(false);
        }
      }}
      footer={
        canDelete ? (
          <div className="mt-6 border-t border-line pt-4">
            {confirming ? (
              <div role="alertdialog" aria-label="Delete this space?" className="rounded-2xl border-[1.5px] border-rust-deep p-3">
                <p className="m-0 font-bold">Delete {space.title} for good?</p>
                <p className="m-0 mt-1 text-[14px] text-muted">
                  {forming ? 'The people on its waiting list will no longer see it.' : 'Everything in it goes too: its posts, photos and rooms. Its members will no longer see it. This can’t be undone.'}
                </p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>Keep it</Button>
                  <Button type="button" disabled={busy} onClick={() => void remove()} className="!bg-rust-deep !text-paper">Yes, delete</Button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className="min-h-11 bg-transparent px-0 text-[15px] font-bold text-rust-deep underline">Delete this space</button>
            )}
          </div>
        ) : (
          <p className="m-0 mt-4 text-[13px] leading-snug text-muted">Open spaces can’t be deleted by their starter or keepers, because they hold other people’s posts. Ask the Niamind team if one needs to go.</p>
        )
      }
    />
  );
}

/** A space before you join it: what it's about and its house rules. With rules, joining means agreeing to them. */
export function JoinSpaceSheet() {
  const { joinPreview, closeJoin } = useCreate();
  const s = joinPreview?.space;
  return (
    <Sheet open={!!s} onClose={closeJoin} title={s?.title ?? 'Space'} size="tall">
      {/* keyed by space, so nothing (a busy button, an error) carries over from the last one shown */}
      {joinPreview ? <JoinPreview key={joinPreview.space.id} space={joinPreview.space} then={joinPreview.then} close={closeJoin} /> : null}
    </Sheet>
  );
}

function JoinPreview({ space: s, then, close }: { space: Space; then: (() => void) | undefined; close: () => void }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rules = s.rules ?? [];
  const forming = s.status === 'forming';

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.joinSpace(s.id, rules.length > 0);
      say(forming ? `You’re on the waiting list. ${s.title} opens at ${SPACE_MIN_MEMBERS} people.` : `You joined ${s.title}.`);
      close();
      then?.();
      void qc.invalidateQueries({ queryKey: ['spaces'] });
    } catch (e) {
      setError(spaceError(e));
      setBusy(false);
    }
  };

  return (
    <div>
      {s.cover ? (
        <div className="-mx-1 mb-4 overflow-hidden rounded-[20px] border-[1.5px] border-ink">
          <Photo media={s.cover} ratio="16 / 9" frameless rounded="rounded-none" sizes="(min-width: 640px) 560px, 100vw" eager />
        </div>
      ) : null}
      <div className="flex items-start gap-3">
        {s.cover ? null : <SpaceBadge space={s} size={52} />}
        <p className="m-0 text-[16px] leading-relaxed">{s.about}</p>
      </div>
      <SpacePhotos photos={s.photos ?? []} title={s.title} className="mt-4" />
      {s.keepers?.length ? <p className="m-0 mt-3 text-[14px] text-muted">Looked after by {s.keepers.map((k) => k.name).join(', ')}.</p> : null}
      {forming ? <p className="m-0 mt-3 text-[14px] font-semibold text-muted">Forming: it opens at {SPACE_MIN_MEMBERS} people.</p> : null}
      <HouseRules rules={rules} className="mt-5" />
      {error ? <p role="alert" className="m-0 mt-4 font-bold text-rust-deep">{error}</p> : null}
      <Button className="mt-5 w-full" disabled={busy} onClick={() => void join()}>
        {rules.length ? (forming ? 'Agree and join the waiting list' : 'Agree and join') : forming ? 'Join the waiting list' : 'Join'}
      </Button>
      {rules.length ? <p className="m-0 mt-2 text-center text-[13px] text-muted">By joining, you agree to keep these house rules.</p> : null}
    </div>
  );
}

/** Invite people from your circle to a forming space. */
export function InviteSheet() {
  const { inviteFor, closeInvite } = useCreate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle, enabled: !!inviteFor });
  const [picked, setPicked] = useState<string[]>([]);
  const friends = circle?.friends ?? [];
  const close = () => {
    setPicked([]);
    closeInvite();
  };
  return (
    <Sheet open={!!inviteFor} onClose={close} title="Invite friends">
      <p className="m-0 text-[15px] leading-snug text-muted">Only people in your circle. They get one quiet invite, and can say no without you being told.</p>
      {friends.length === 0 ? <p className="mt-4 text-muted">Your circle is empty for now. Spaces also fill from their waiting lists.</p> : null}
      <div className="mt-3 flex flex-col">
        {friends.map((f) => {
          const on = picked.includes(f.id);
          return (
            <label key={f.id} className="nm-line flex min-h-14 items-center gap-3 py-1.5">
              <Avatar a={f.avatar} size={40} />
              <span className="flex-1 text-[17px] font-bold">{f.name}</span>
              <input type="checkbox" className="size-6 accent-teal" checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== f.id) : [...p, f.id]))} />
            </label>
          );
        })}
      </div>
      <div className="mt-4 flex gap-2.5">
        <Button
          className="flex-1"
          disabled={picked.length === 0}
          onClick={async () => {
            try {
              const n = await api.inviteToSpace(inviteFor!, picked);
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
        <Button variant="secondary" onClick={close}>Later</Button>
      </div>
    </Sheet>
  );
}
