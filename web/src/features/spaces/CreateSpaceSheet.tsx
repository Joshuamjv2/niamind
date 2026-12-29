import { SpaceCover } from '@/features/spaces/SpaceCover';
import { ToOpen } from './ToOpen';
import { RemoveKeeper } from './RemoveKeeper';
import { WayIn } from './WayIn';
import { KnownHere } from './KnownHere';
import { SpaceReports } from '@/features/team/TeamReports';
import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Person, type Space } from '@/data/api';

import { SpaceEditor, draftOf } from './SpaceEditor';
import { SpaceBadge } from './SpaceBadge';
import { HouseRules } from './HouseRules';
import { SpacePhotos } from './SpacePhotos';
import { useAuth } from '@/features/auth/store';
import { Button, Hint, Sheet, TypeToConfirm, useStillHere, useToast } from '@/ui';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';
import { PersonField } from '@/features/people/PersonField';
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
            const { id, status } = await api.createSpace({
              title: d.title,
              about: d.about,
              colour: d.colour,
              ...(d.look === 'ours' ? { ours: true } : {}),
              ...(d.mark ? { mark: d.mark } : {}),
              ...(d.picture ? { picture: d.picture.id } : {}),
              ...(d.cover ? { cover: d.cover.id } : {}),
              rules: d.rules,
              ...(d.private ? { private: true } : {}),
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
  const still = useStillHere();
  const canDelete = space.canDelete ?? (!!space.mine && space.status !== 'open');
  const again = space.status === 'declined' && !!space.mine;
  const initial = { ...draftOf(space), title: space.newTitle ?? space.title };

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteSpace(space.id);
      say(`${space.title} is deleted.`);
      if (still()) done();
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
      waiting={space.newTitle ? { name: space.newTitle, now: space.title } : undefined}
      submitLabel={again ? 'Send it again' : 'Save changes'}
      busy={busy}
      error={error}
      onSubmit={async (d) => {
        setError(null);
        setBusy(true);
        try {
          const photos = d.photos.map((p) => p.id);
          const photosChanged = photos.join() !== initial.photos.map((p) => p.id).join();
          await api.updateSpace(space.id, {
            ...(d.title.trim() !== initial.title ? { title: d.title } : {}),
            about: d.about,
            colour: d.colour,
            // a letter follows the name that is up, not one still waiting
            ...(d.look === 'ours' ? { ours: true } : {}),
            mark: d.mark ?? ((d.title.trim() === initial.title ? space.title : d.title.trim())[0] ?? 'S').toUpperCase(),
            rules: d.rules,
            private: d.private,
            topics: d.topics,
            own_topics: d.ownTopics,
            ...(d.cover?.id !== initial.cover?.id ? { cover: d.cover?.id ?? null } : {}),
            ...(d.picture?.id !== initial.picture?.id ? { picture: d.picture?.id ?? null } : {}),
            ...(photosChanged ? { photos } : {}),
          });
          // close as soon as it's saved; the lists catch up behind
          if (again) await api.sendSpaceAgain(space.id);
          const now = again ? null : await api.space(space.id).catch(() => null);
          say(
            again
              ? 'Sent. We’ll tell you when it’s open.'
              : now?.newTitle && now.newTitle !== space.newTitle
                ? 'Saved. The new name is waiting for approval.'
                : 'Saved.',
          );
          if (still()) done();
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

/** Who looks after the space: add another member (their name brings them up), or take someone off. */
function Keepers({ space }: { space: Space }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [handle, setHandle] = useState('');
  const [who, setWho] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [keepers, setKeepers] = useState(space.keepers ?? []);
  const [off, setOff] = useState<(typeof keepers)[number] | null>(null);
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
              onClick={() => setOff(k)}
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
      <RemoveKeeper
        keeper={off}
        space={space.title}
        busy={busy}
        onClose={() => setOff(null)}
        onConfirm={(k) =>
          void run(
            () => api.removeKeeper(space.id, k.handle),
            () => setKeepers((ks) => ks.filter((x) => x.handle !== k.handle)),
          ).then(() => setOff(null))
        }
      />
      <form
        className="mt-2 flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const h = handle.trim();
          if (!h) return;
          void run(
            () => api.addKeeper(space.id, h),
            () => {
              const at = h.startsWith('@') ? h : `@${h}`;
              setKeepers((ks) => [
                ...ks.filter((x) => x.handle !== at),
                { name: who?.handle === at ? who.name : at.slice(1), handle: at },
              ]);
              setHandle('');
            },
          );
        }}
      >
        <PersonField
          label="Add a keeper by their name or handle"
          value={handle}
          onChange={setHandle}
          onPick={setWho}
          find={(q) => api.couldKeep(space.id, q)}
          from={space.id}
          none="Nobody in this space by that name"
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
  const say = useToast((x) => x.say);
  const navigate = useNavigate();
  const compose = useRoomUi((x) => x.compose);
  const rules = s.rules ?? [];
  // lists don't say if this person was removed from it, or what changed since; the space itself does
  const { data: now } = useQuery({ queryKey: qk.space(s.id), queryFn: () => api.space(s.id) });
  const joined = () => {
    close();
    if (then) {
      say(`You joined ${s.title}.`);
      then();
    } else {
      // land inside it, in its own tab, with a nudge to say hello
      say(`You joined ${s.title}. Say hello?`, { label: 'Post', run: () => compose(s.id) });
      void navigate({ to: '/out-there', search: { space: s.id } });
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
      {(now ?? s).gathering ? <ToOpen space={now ?? s} className="mt-5" /> : null}
      <div className="mt-5">
        <WayIn space={now ?? s} joined={joined} />
      </div>
    </div>
  );
}
