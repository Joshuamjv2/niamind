import { useAuth } from '@/features/auth/store';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCode } from '@/data/api';
import { albumApi, albumKey, type Album, type AlbumEdit, type AlbumPhoto } from '@/data/api/album';
import { describeError } from '@/features/auth/messages';
import { Avatar, Button, Sheet, useToast, Waiting } from '@/ui';
import { HeartIcon } from '@/app/shell/icons';

const action = 'relative flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-white/10 px-1 text-white';

/** Under an open album photo: its few words, then what you can do with it (yours), or a heart (a friend's). */
export function AlbumFooter({
  who,
  album,
  photo,
  preview = false,
}: {
  who: string;
  album: Album;
  photo: AlbumPhoto;
  preview?: boolean;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [draft, setDraft] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'collect' | 'delete' | 'hearts'>(null);
  const [busy, setBusy] = useState(false);
  const [beat, setBeat] = useState(false);

  const put = (fn: (a: Album) => Album) => qc.setQueryData<Album>(albumKey(who), (a) => (a ? fn(a) : a));
  const swap = (next: AlbumPhoto) => put((a) => ({ ...a, photos: a.photos.map((p) => (p.id === next.id ? next : p)) }));

  const edit = async (e: AlbumEdit, done?: string) => {
    setBusy(true);
    try {
      swap(await albumApi.edit(photo.id, e));
      if (done) say(done);
      return true;
    } catch (err) {
      say(describeError(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveWords = async (ev: FormEvent) => {
    ev.preventDefault();
    if (draft === null) return;
    if (await edit({ words: draft.trim() })) setDraft(null);
  };

  const words: ReactNode =
    draft !== null ? (
      <form onSubmit={saveWords} className="mx-auto flex w-full max-w-xl gap-2">
        <input
          autoFocus
          aria-label="A few words about this photo"
          placeholder="A few words, about this moment"
          maxLength={300}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault(); // just stop writing: the photo stays open
              e.stopPropagation();
              setDraft(null);
            }
          }}
          className="min-h-11 flex-1 rounded-full border-[1.5px] border-white/50 bg-white/10 px-4 text-[15px] text-white placeholder:text-white/60"
        />
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-full bg-mustard px-4 text-[15px] font-extrabold text-ink"
        >
          Keep
        </button>
      </form>
    ) : photo.words ? (
      album.mine ? (
        <button
          type="button"
          onClick={() => setDraft(photo.words)}
          aria-label={`${photo.words}. Change these words`}
          className="mx-auto block max-w-xl px-3 py-1 text-center font-hand text-2xl leading-tight text-white"
        >
          {photo.words}
        </button>
      ) : (
        <p className="m-0 mx-auto max-w-xl px-3 py-1 text-center font-hand text-2xl leading-tight text-white">
          {photo.words}
        </p>
      )
    ) : album.mine ? (
      <button
        type="button"
        onClick={() => setDraft('')}
        className="mx-auto flex min-h-10 items-center rounded-full border-[1.5px] border-dashed border-white/50 px-4 text-sm font-bold text-white/85"
      >
        + Add a few words
      </button>
    ) : null;

  if (preview) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex min-h-12 items-center justify-center">
          {photo.words ? (
            <p className="m-0 mx-auto max-w-xl px-3 py-1 text-center font-hand text-2xl leading-tight text-white">
              {photo.words}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (!album.mine) {
    const toggle = async () => {
      const on = !photo.hearted;
      swap({ ...photo, hearted: on });
      setBeat(on);
      try {
        await albumApi.heart(photo.id, on);
      } catch {
        swap(photo);
        say('Could not leave a heart right now.');
      }
    };
    return (
      <div className="flex flex-col gap-2">
        <div className="flex min-h-12 items-center justify-center">{words}</div>
        <div className="mx-auto flex w-full max-w-sm gap-2">
          <button
            type="button"
            aria-pressed={photo.hearted}
            aria-label="Leave a heart"
            onClick={() => void toggle()}
            className={action}
          >
            <span className={beat ? 'nm-pop' : undefined}>
              <HeartIcon filled={photo.hearted} />
            </span>
          </button>
        </div>
      </div>
    );
  }

  const hearts = photo.hearts ?? 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-12 items-center justify-center">{words}</div>
      <div className="mx-auto grid w-full max-w-xl grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => setSheet('hearts')}
          disabled={!hearts}
          className={`${action} gap-1.5 text-sm font-extrabold disabled:opacity-60`}
          aria-label={
            hearts
              ? `${hearts} ${hearts === 1 ? 'heart' : 'hearts'}${photo.newHearts ? `, ${photo.newHearts} new` : ''}. See who`
              : 'No hearts yet'
          }
        >
          <HeartIcon filled={hearts > 0} />
          {hearts ? <span aria-hidden="true">{hearts}</span> : null}
          {photo.newHearts ? (
            <span aria-hidden="true" className="absolute right-2 top-2 size-2.5 rounded-full bg-mustard" />
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => setSheet('collect')}
          aria-label="Put it in a collection"
          className={action}
        >
          <CollectIcon />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void edit(
              { private: !photo.private },
              photo.private
                ? 'Shared. Your friends can see this one now.'
                : 'Just for you now. Your friends can’t see it.',
            )
          }
          aria-label={photo.private ? 'Share with friends' : 'Make it just me'}
          className={action}
        >
          {photo.private ? (
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="9" cy="8" r="3.2" />
              <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
              <circle cx="17" cy="9" r="2.6" />
              <path d="M16 14.2c2.8.2 5 2.6 5 5.8" />
            </svg>
          )}
        </button>
        <button type="button" onClick={() => setSheet('delete')} aria-label="Delete" className={action}>
          <TrashIcon />
        </button>
      </div>

      <HeartsSheet
        open={sheet === 'hearts'}
        onClose={() => setSheet(null)}
        photo={photo}
        onSeen={() =>
          put((a) => ({
            ...a,
            newHearts: Math.max(0, a.newHearts - (photo.newHearts ?? 0)),
            photos: a.photos.map((p) => (p.id === photo.id ? { ...p, newHearts: 0 } : p)),
          }))
        }
      />
      <CollectSheet
        open={sheet === 'collect'}
        onClose={() => setSheet(null)}
        album={album}
        photo={photo}
        onEdit={edit}
        onNew={(c) => put((a) => ({ ...a, collections: [...a.collections, c] }))}
      />
      <DeletePhotoSheet open={sheet === 'delete'} onClose={() => setSheet(null)} who={who} photo={photo} />
    </div>
  );
}

const CollectIcon = () => (
  <svg
    aria-hidden="true"
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <rect x="3" y="6" width="14" height="14" rx="2" />
    <path d="M7 3h12a2 2 0 0 1 2 2v12M10 10v6M7 13h6" />
  </svg>
);
const TrashIcon = () => (
  <svg
    aria-hidden="true"
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </svg>
);

/** "Delete this photo?" — used from the open photo and from press-and-hold on the grid. */
export function DeletePhotoSheet({
  open,
  onClose,
  who,
  photo,
}: {
  open: boolean;
  onClose: () => void;
  who: string;
  photo: AlbumPhoto;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Delete this photo?">
      <div className="flex gap-2.5">
        <Button variant="secondary" className="flex-1" onClick={onClose}>
          Keep it
        </Button>
        <Button
          className="flex-1 !bg-rust-deep"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await albumApi.remove(photo.id);
              onClose();
              qc.setQueryData<Album>(albumKey(who), (a) =>
                a ? { ...a, photos: a.photos.filter((p) => p.id !== photo.id) } : a,
              );
              say('Deleted from your album.');
            } catch (e) {
              say(describeError(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Delete
        </Button>
      </div>
    </Sheet>
  );
}

function HeartsSheet({
  open,
  onClose,
  photo,
  onSeen,
}: {
  open: boolean;
  onClose: () => void;
  photo: AlbumPhoto;
  onSeen: () => void;
}) {
  const myId = useAuth((s) => s.user?.id);
  const { data, isPending } = useQuery({
    queryKey: ['album', 'hearts', photo.id],
    queryFn: async () => {
      const people = await albumApi.hearters(photo.id);
      onSeen();
      return people;
    },
    enabled: open,
  });
  return (
    <Sheet open={open} onClose={onClose} title="Hearts on this photo">
      {isPending ? <Waiting as="list" n={2} className="mt-3" /> : null}
      <ul className="m-0 mt-3 grid list-none gap-2 p-0">
        {(data ?? []).map((p) => (
          <li key={p.id} className="flex items-center gap-3">
            <Avatar a={p.avatar} label={p.id === myId ? 'You' : p.name} size={40} />
            <span className="font-bold">{p.id === myId ? 'You' : p.name}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function CollectSheet({
  open,
  onClose,
  album,
  photo,
  onEdit,
  onNew,
}: {
  open: boolean;
  onClose: () => void;
  album: Album;
  photo: AlbumPhoto;
  onEdit: (e: AlbumEdit, done?: string) => Promise<boolean>;
  onNew: (c: { id: string; name: string }) => void;
}) {
  const say = useToast((s) => s.say);
  const [name, setName] = useState('');
  const toggle = (id: string) => {
    const has = photo.collections.includes(id);
    void onEdit({ collections: has ? photo.collections.filter((c) => c !== id) : [...photo.collections, id] });
  };
  const make = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    try {
      const c = await albumApi.addCollection(n);
      onNew(c);
      setName('');
      await onEdit(
        { collections: [...photo.collections, c.id] },
        `${c.name}: a new collection, with this photo in it.`,
      );
    } catch (err) {
      say(errorCode(err) === 'too_many_collections' ? 'You have 20 collections already.' : describeError(err));
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Put it in a collection">
      <ul className="m-0 grid list-none gap-2 p-0">
        {album.collections.map((c) => {
          const on = photo.collections.includes(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(c.id)}
                className={`flex min-h-12 w-full items-center justify-between rounded-2xl border-[1.5px] border-ink px-4 text-base font-bold text-ink ${on ? 'bg-mint' : 'bg-paper'}`}
              >
                <span>{c.name}</span>
                <span aria-hidden="true">{on ? '✓' : '+'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <form onSubmit={make} className="mt-3 flex gap-2">
        <input
          aria-label="Name a new collection"
          placeholder="New collection, like Sunday walks"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-h-12 min-w-0 flex-1 rounded-2xl border-[1.5px] border-ink bg-paper px-3.5 text-[15px] text-ink"
        />
        <Button type="submit" disabled={!name.trim()}>
          Make it
        </Button>
      </form>
    </Sheet>
  );
}
