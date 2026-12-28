import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { albumApi, albumKey, type Album, type AlbumCollection, type AlbumPhoto } from '@/data/api/album';
import { describeError } from '@/features/auth/messages';
import { Photo } from '@/features/media/Photo';
import { Button, Sheet, TypeToConfirm, useToast } from '@/ui';

type View = 'main' | 'add' | 'rename' | 'delete';

const row = 'flex min-h-12 w-full items-center gap-3 bg-transparent px-1 text-left text-[16px] font-bold';

/**
 * One of your collections: what's in it, and everything you can do with it.
 * `showing`: the album is showing just this collection's photos right now.
 */
export function CollectionSheet({
  open,
  onClose,
  who,
  album,
  collection,
  showing,
  onShow,
  onFromPhone,
  startAdding = false,
}: {
  open: boolean;
  onClose: () => void;
  who: string;
  album: Album;
  collection: AlbumCollection;
  showing: boolean;
  onShow: (on: boolean) => void;
  onFromPhone: () => void;
  startAdding?: boolean;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [view, setView] = useState<View>(startAdding ? 'add' : 'main');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(collection.name);
  const [chosen, setChosen] = useState<string[]>([]);

  const inIt = album.photos.filter((p) => p.collections.includes(collection.id));
  const outside = album.photos.filter((p) => !p.collections.includes(collection.id));
  const put = (fn: (a: Album) => Album) => qc.setQueryData<Album>(albumKey(who), (a) => (a ? fn(a) : a));
  const close = () => {
    onClose();
    setView('main');
    setChosen([]);
    setName(collection.name);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      say(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const pin = async (on: boolean) => {
    try {
      const c = await albumApi.editCollection(collection.id, { pinned: on });
      put((a) => {
        const rest = a.collections.filter((x) => x.id !== c.id);
        // pinned ones first on the shelf, as the server keeps them
        return {
          ...a,
          collections: on ? [c, ...rest] : [...rest.filter((x) => x.pinned), c, ...rest.filter((x) => !x.pinned)],
        };
      });
      close();
    } catch {
      /* the shelf stays as it was */
    }
  };
  const share = (on: boolean) =>
    run(async () => {
      const c = await albumApi.editCollection(collection.id, { shared: on });
      put((a) => ({
        ...a,
        collections: a.collections.map((x) => (x.id === c.id ? c : x)),
        photos: a.photos.map((p) => (p.collections.includes(c.id) ? { ...p, private: !on } : p)),
      }));
      say(on ? `${c.name} is shared with your friends.` : `${c.name} is just for you now.`);
    });

  const rename = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n || n === collection.name) return setView('main');
    void run(async () => {
      const c = await albumApi.editCollection(collection.id, { name: n });
      put((a) => ({ ...a, collections: a.collections.map((x) => (x.id === c.id ? c : x)) }));
      setName(c.name);
      setView('main');
    });
  };

  const remove = () =>
    run(async () => {
      await albumApi.removeCollection(collection.id);
      put((a) => ({
        ...a,
        collections: a.collections.filter((c) => c.id !== collection.id),
        photos: a.photos.map((p) => ({ ...p, collections: p.collections.filter((c) => c !== collection.id) })),
      }));
      if (showing) onShow(false);
      close();
      say(`${collection.name} is gone. Its photos are still in your album.`);
    });

  const addChosen = () =>
    run(async () => {
      const done: AlbumPhoto[] = [];
      for (const id of chosen) {
        const p = album.photos.find((x) => x.id === id);
        if (!p) continue;
        done.push(await albumApi.edit(p.id, { collections: [...p.collections, collection.id] }));
      }
      put((a) => ({ ...a, photos: a.photos.map((p) => done.find((d) => d.id === p.id) ?? p) }));
      setChosen([]);
      setView('main');
      say(done.length === 1 ? `Added to ${collection.name}.` : `${done.length} photos added to ${collection.name}.`);
    });

  const title =
    view === 'add'
      ? `Add to ${collection.name}`
      : view === 'rename'
        ? 'Rename'
        : view === 'delete'
          ? `Delete ${collection.name}?`
          : collection.name;

  return (
    <Sheet open={open} onClose={close} title={title} size={view === 'add' ? 'tall' : 'peek'}>
      {view === 'main' ? (
        <>
          <div className="flex items-center gap-3">
            <div className="grid flex-1 grid-cols-4 gap-1">
              {inIt.slice(0, 4).map((p) => (
                <Photo key={p.id} media={p.photo} ratio="1 / 1" sizes="80px" alt="" frameless rounded="rounded-md" />
              ))}
            </div>
          </div>
          <p className="m-0 mt-2 text-sm font-bold text-muted">
            {inIt.length} {inIt.length === 1 ? 'photo' : 'photos'} ·{' '}
            {collection.shared ? 'Shared with friends' : 'Just me'}
          </p>
          <ul className="m-0 mt-2 flex list-none flex-col p-0">
            {[
              {
                label: showing ? 'Show all photos' : 'See its photos',
                onSelect: () => {
                  onShow(!showing);
                  close();
                },
              },
              { label: 'Add photos', onSelect: () => setView('add') },
              {
                label: collection.shared ? 'Make it just me' : 'Share with friends',
                onSelect: () => void share(!collection.shared),
              },
              { label: collection.pinned ? 'Unpin' : 'Pin to the front', onSelect: () => void pin(!collection.pinned) },
              { label: 'Rename', onSelect: () => setView('rename') },
              { label: 'Delete', danger: true, onSelect: () => setView('delete') },
            ].map((a) => (
              <li key={a.label} className="border-b border-dashed border-line last:border-b-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={a.onSelect}
                  className={`${row} disabled:opacity-60 ${a.danger ? 'text-rust-deep' : 'text-ink'}`}
                >
                  {a.label}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {view === 'add' ? (
        <div className="flex h-full flex-col">
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              close();
              onFromPhone();
            }}
          >
            + From this device
          </Button>
          {outside.length ? (
            <ul className="m-0 mt-3 grid list-none grid-cols-3 gap-1 p-0 md:grid-cols-4">
              {outside.map((p) => {
                const on = chosen.includes(p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`Photo${p.words ? `: ${p.words}` : ''}`}
                      onClick={() => setChosen((c) => (on ? c.filter((x) => x !== p.id) : [...c, p.id]))}
                      className={`relative block w-full rounded-lg ${on ? 'ring-[3px] ring-teal' : ''}`}
                    >
                      <Photo
                        media={p.photo}
                        ratio="1 / 1"
                        sizes="(min-width: 768px) 140px, 33vw"
                        alt=""
                        frameless
                        rounded="rounded-lg"
                      />
                      {on ? (
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-teal text-sm font-extrabold text-white"
                        >
                          ✓
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="nm-muted mt-4 text-center text-[15px]">Every photo is in it already.</p>
          )}
          <div className="sticky bottom-0 mt-3 flex gap-2.5 bg-cream pt-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setChosen([]);
                setView('main');
              }}
            >
              Back
            </Button>
            <Button className="flex-1" disabled={!chosen.length || busy} onClick={() => void addChosen()}>
              {chosen.length ? `Add ${chosen.length}` : 'Add'}
            </Button>
          </div>
        </div>
      ) : null}

      {view === 'rename' ? (
        <form onSubmit={rename} className="flex flex-col gap-2.5">
          <input
            autoFocus
            aria-label="Collection name"
            className="nm-field"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="flex gap-2.5">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setName(collection.name);
                setView('main');
              }}
            >
              Back
            </Button>
            <Button type="submit" className="flex-1" disabled={!name.trim() || busy}>
              Keep
            </Button>
          </div>
        </form>
      ) : null}

      {view === 'delete' ? (
        <TypeToConfirm
          name={collection.name}
          busy={busy}
          onCancel={() => setView('main')}
          onConfirm={() => void remove()}
        />
      ) : null}
    </Sheet>
  );
}
