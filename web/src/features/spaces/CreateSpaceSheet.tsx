import { SpaceCover } from '@/features/spaces/SpaceCover';
import { ShowMe } from './ShowMe';
import { KnownHere } from './KnownHere';
import { SpaceReports } from '@/features/team/TeamReports';
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk, type Space } from '@/data/api';

import { SpaceEditor, draftOf, type SpaceDraft } from './SpaceEditor';
import { RemovedBox } from './RemovedBox';
import { SpaceBadge } from './SpaceBadge';
import { HouseRules } from './HouseRules';
import { SpacePhotos } from './SpacePhotos';
import { useAuth } from '@/features/auth/store';
import { Avatar, Button, Sheet, useToast, Hint, TypeToConfirm } from '@/ui';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';
import { TopicChips } from './TopicChips';
import { useRoomUi } from '@/features/rooms/roomStore';

/** Start a space: a name, what it's about, how it looks, its house rules. The team has a look before it opens. */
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
      {team ? null : (
        <Hint id="create-space" className="text-[15px] leading-snug text-muted">
          We have a look at every new space before it opens.
        </Hint>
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
            const { id, status } = await api.createSpace({
              title: d.title,
              about: d.about,
              colour: d.colour,
              ...(d.mark ? { mark: d.mark } : {}),
              ...(cover ? { cover } : {}),
              rules: d.rules,
              ...(d.photos.length ? { photos: d.photos.map((p) => p.id) } : {}),
              ...(d.topics.length ? { topics: d.topics } : {}),
              ...(d.ownTopics.length ? { own_topics: d.ownTopics } : {}),
            });
            await qc.invalidateQueries({ queryKey: ['spaces'] });
            void qc.invalidateQueries({ queryKey: ['admin'] });
            if (team) {
              say(`${d.title.trim()} is open.`);
              useCreate.getState().closeCreateSpace();
              return;
            }
            if (status === 'waiting') {
              say('Sent. We’ll tell you when it’s open.');
              useCreate.getState().closeCreateSpace();
              void navigate({ to: '/spaces' });
              return;
            }
            say(`${d.title.trim()} is open.`);
            void navigate({ to: '/out-there', search: { space: id } });
            // nobody to invite yet: the space is enough
            const circle = await qc.fetchQuery({ queryKey: qk.circle, queryFn: api.circle }).catch(() => null);
            if (circle?.friends.length) invite(id);
            else useCreate.getState().closeCreateSpace();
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

/** Its starter, a keeper or the team edits a space. The starter can delete it before it opens; the team, any time. */
export function EditSpaceSheet() {
  const { editFor, closeEdit } = useCreate();
  return (
    <Sheet
      open={!!editFor}
      onClose={closeEdit}
      title={editFor?.mine ? 'Edit your space' : `Edit ${editFor?.title ?? 'space'}`}
      size="tall"
    >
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
  const canDelete = space.canDelete ?? (!!space.mine && space.status !== 'open');
  const again = space.status === 'declined' && !!space.mine;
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
      submitLabel={again ? 'Send it again' : 'Save changes'}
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
            topics: d.topics,
            own_topics: d.ownTopics,
            ...(after !== before ? { cover: after ?? null } : {}),
            ...(photosChanged ? { photos } : {}),
          });
          // close as soon as it's saved; the lists catch up behind
          if (again) await api.sendSpaceAgain(space.id);
          say(again ? 'Sent. We’ll tell you when it’s open.' : 'Saved.');
          done();
          void qc.invalidateQueries({ queryKey: ['spaces'] });
          void qc.invalidateQueries({ queryKey: ['admin'] });
        } catch (err) {
          setError(spaceError(err));
          setBusy(false);
        }
      }}
      footer={
        <>
          {space.status === 'open' ? <SpaceReports slug={space.id} /> : null}
          {space.status === 'open' ? <Keepers space={space} /> : null}
          {canDelete ? (
            <div className="mt-6 border-t border-line pt-4">
              {confirming ? (
                <div
                  role="alertdialog"
                  aria-label="Delete this space?"
                  className="rounded-2xl border-[1.5px] border-rust-deep p-3"
                >
                  <p className="m-0 mb-3 font-bold">Delete {space.title} for good?</p>
                  <TypeToConfirm
                    name={space.title}
                    busy={busy}
                    onCancel={() => setConfirming(false)}
                    onConfirm={() => void remove()}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="min-h-11 bg-transparent px-0 text-[15px] font-bold text-rust-deep underline"
                >
                  Delete this space
                </button>
              )}
            </div>
          ) : null}
        </>
      }
    />
  );
}

/** Who looks after the space: add another member by their handle, or take someone off. */
function Keepers({ space }: { space: Space }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [keepers, setKeepers] = useState(space.keepers ?? []);
  const run = async (fn: () => Promise<unknown>, after: () => void) => {
    setBusy(true);
    try {
      await fn();
      after();
      void qc.invalidateQueries({ queryKey: ['spaces'] });
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="keepers-title" className="mt-6 border-t border-line pt-4">
      <h3 id="keepers-title" className="m-0 text-[15px] font-bold">
        Keepers
      </h3>
      <ul className="m-0 mt-2 list-none p-0">
        {keepers.map((k) => (
          <li key={k.handle} className="flex min-h-11 items-center justify-between gap-2">
            <span>
              <span className="font-bold">{k.name}</span> <span className="text-sm text-muted">{k.handle}</span>
            </span>
            <button
              type="button"
              disabled={busy}
              aria-label={`Take ${k.name} off`}
              onClick={() =>
                void run(
                  () => api.removeKeeper(space.id, k.handle),
                  () => setKeepers((ks) => ks.filter((x) => x.handle !== k.handle)),
                )
              }
              className="grid size-11 place-items-center rounded-full bg-transparent text-muted"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const h = handle.trim();
          if (!h) return;
          void run(
            () => api.addKeeper(space.id, h),
            () => {
              const at = h.startsWith('@') ? h : `@${h}`;
              setKeepers((ks) => [...ks.filter((x) => x.handle !== at), { name: at.slice(1), handle: at }]);
              setHandle('');
            },
          );
        }}
      >
        <input
          className="nm-field flex-1"
          aria-label="Add a keeper by their handle"
          placeholder="@handle"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <Button type="submit" variant="secondary" disabled={busy || !handle.trim()}>
          Add
        </Button>
      </form>
    </section>
  );
}

/** A space before you join it: what it's about and its house rules. With rules, joining means agreeing to them. */
export function JoinSpaceSheet() {
  const { joinPreview, closeJoin } = useCreate();
  const s = joinPreview?.space;
  return (
    <Sheet open={!!s} onClose={closeJoin} title={s?.title ?? 'Space'} size="tall">
      {/* keyed by space, so nothing (a busy button, an error) carries over from the last one shown */}
      {joinPreview ? (
        <JoinPreview key={joinPreview.space.id} space={joinPreview.space} then={joinPreview.then} close={closeJoin} />
      ) : null}
    </Sheet>
  );
}

function JoinPreview({ space: s, then, close }: { space: Space; then: (() => void) | undefined; close: () => void }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const navigate = useNavigate();
  const compose = useRoomUi((x) => x.compose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const rules = s.rules ?? [];
  // lists don't say if this person was removed from it; the space itself does
  const { data: now } = useQuery({ queryKey: qk.space(s.id), queryFn: () => api.space(s.id) });

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.joinSpace(s.id, { agreeRules: rules.length > 0, shown });
      close();
      void qc.invalidateQueries({ queryKey: ['spaces'] });
      if (then) {
        say(`You joined ${s.title}.`);
        then();
      } else {
        // land inside it, in its own tab, with a nudge to say hello
        say(`You joined ${s.title}. Say hello?`, { label: 'Post', run: () => compose(s.id) });
        void navigate({ to: '/out-there', search: { space: s.id } });
      }
    } catch (e) {
      if (errorCode(e) === 'removed') await qc.invalidateQueries({ queryKey: qk.space(s.id) });
      else setError(spaceError(e));
      setBusy(false);
    }
  };

  return (
    <div>
      {s.cover ? (
        <div className="-mx-1 mb-4 overflow-hidden rounded-[20px] border-[1.5px] border-ink">
          <SpaceCover cover={s.cover} title={s.title} ratio="16 / 9" sizes="(min-width: 640px) 560px, 100vw" />
        </div>
      ) : null}
      <div className="flex items-start gap-3">
        {s.cover ? null : <SpaceBadge space={s} size={52} />}
        <p className="m-0 text-[16px] leading-relaxed">{s.about}</p>
      </div>
      <KnownHere space={s} full />
      <SpacePhotos photos={s.photos ?? []} title={s.title} className="mt-4" />
      <TopicChips ids={s.topics} className="mt-3" />
      {rules.length ? (
        // folded, so the button is right there; one tap opens them
        <details className="mt-4 border-t-[1.5px] border-dashed border-line pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[16px] font-bold">
            {rules.length} house {rules.length === 1 ? 'rule' : 'rules'}
            <span className="text-[15px] text-link">Read ▾</span>
          </summary>
          <HouseRules rules={rules} className="mt-1" />
        </details>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 mt-4 font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
      {now?.removed ? (
        <div className="mt-5">
          <RemovedBox slug={s.id} title={s.title} state={now.removed} />
        </div>
      ) : (
        <div className="mt-5">
          <ShowMe on={shown} onChange={setShown} />
          <Button className="mt-4 w-full" disabled={busy} onClick={() => void join()}>
            {rules.length ? 'Agree and join' : 'Join'}
          </Button>
        </div>
      )}
      {rules.length && !now?.removed ? (
        <p className="m-0 mt-2 text-center text-[13px] text-muted">By joining, you agree to keep these house rules.</p>
      ) : null}
    </div>
  );
}

/** Invite people from your circle to a space. */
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
      <p className="m-0 text-[15px] leading-snug text-muted">
        Only people in your circle. They get one quiet invite, and can say no without you being told.
      </p>
      <div className="mt-3 flex flex-col">
        {friends.map((f) => {
          const on = picked.includes(f.id);
          return (
            <label key={f.id} className="nm-line flex min-h-14 items-center gap-3 py-1.5">
              <Avatar a={f.avatar} size={40} />
              <span className="flex-1 text-[17px] font-bold">{f.name}</span>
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
        <Button variant="secondary" onClick={close}>
          Later
        </Button>
      </div>
    </Sheet>
  );
}
