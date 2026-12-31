import { useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk } from '@/data/api';
import { albumApi, albumKey, type Album, type AlbumPhoto } from '@/data/api/album';
import { mediaApi } from '@/data/api/media';
import { describeError } from '@/features/auth/messages';
import { uploadPhoto } from '@/features/media/upload';
import { PhotoViewer, viewerSource, type ViewerPhoto } from '@/ui/PhotoViewer';
import { Button, DidNotLoad, emptyLink, emptyLinkQuiet, EmptyPage, QuickMenu, useToast, Waiting } from '@/ui';
import { byMonth, dayLabel, dayOf, fromWhen, onThisDay } from './dates';
import { AlbumFooter, CollectSheet, DeletePhotoSheet } from './AlbumFooter';
import { PhonePictures } from './PhonePictures';
import { CollectionSheet } from './CollectionSheet';
import { AlbumHeader } from './AlbumHeader';
import { PendingPhotos, PhotoSection } from './AlbumGrid';
import { Shelves } from './AlbumShelves';
import { OnThisDay } from './OnThisDay';

/** 'all', 'shared' (what friends can see), or a collection's id */
type Filter = 'all' | 'shared' | string;
type Pending = { key: string; url: string; percent: number };

/** Your album (who = 'me') or a friend's. Only friends see an album, and never the photos kept "just me". */
/** `preview`: your own album exactly as a friend sees it (no photos kept just for you, no controls). */
export function AlbumScreen({
  who,
  embedded = false,
  preview = false,
}: {
  who: string;
  embedded?: boolean;
  preview?: boolean;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: albumKey(who),
    queryFn: () => albumApi.get(who),
    retry: (n, e) => errorCode(e) !== 'not_friends' && n < 2,
  });
  const limits = useQuery({
    queryKey: ['media', 'limits'],
    queryFn: mediaApi.limits,
    staleTime: 10 * 60_000,
    retry: 1,
    enabled: who === 'me',
  });
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<number | null>(null);
  const [surprise, setSurprise] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [fresh, setFresh] = useState<string[]>([]);
  const pick = useRef<HTMLInputElement>(null);

  // owner: it's your album, so you can change it even while seeing it the way friends do (your profile)
  const owner = data?.mine ?? who === 'me';
  const mine = owner && !preview;
  const all = useMemo(() => (data?.photos ?? []).filter((p) => !preview || !p.private), [data, preview]);
  const shown = useMemo(
    () =>
      filter === 'all'
        ? all
        : filter === 'shared'
          ? all.filter((p) => !p.private)
          : all.filter((p) => p.collections.includes(filter)),
    [all, filter],
  );
  // pinned photos sit in their own row at the top of the whole album, and not again in their month
  const pinned = filter === 'all' ? shown.filter((p) => p.pinned) : [];
  const months = byMonth(pinned.length ? shown.filter((p) => !p.pinned) : shown);
  const memory = mine && filter === 'all' ? onThisDay(all) : null;
  const sharedOnes = all.filter((p) => !p.private);

  const put = (fn: (a: Album) => Album) => qc.setQueryData<Album>(albumKey(who), (a) => (a ? fn(a) : a));
  const [shelf, setShelf] = useState<string | null>(null);
  const [adding, setAdding] = useState(false); // open the collection on choosing photos for it
  const shelfCollection = data?.collections.find((c) => c.id === shelf);
  // a photo's quick options: press and hold, or its ⋮ (`dots`: no Open, you're looking right at it)
  const [held, setHeld] = useState<{
    photo: AlbumPhoto;
    sheet: null | 'menu' | 'collect' | 'delete';
    dots?: boolean;
  } | null>(null);
  const heldPhoto = held ? (data?.photos.find((p) => p.id === held.photo.id) ?? held.photo) : null;
  const quickEdit = async (id: string, e: Parameters<typeof albumApi.edit>[1], done?: string) => {
    try {
      const next = await albumApi.edit(id, e);
      put((a) => ({ ...a, photos: a.photos.map((p) => (p.id === next.id ? next : p)) }));
      if (done) say(done);
      return true;
    } catch (err) {
      say(describeError(err));
      return false;
    }
  };
  const openPhoto = (id: string, label = '') => {
    const i = shown.findIndex((p) => p.id === id);
    if (i < 0) return;
    setSurprise(label);
    setOpen(i);
  };

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    if (!limits.data) return say('One moment, we are getting ready. Please try again.');
    let kept = 0;
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Math.random()}`;
      const url = URL.createObjectURL(file);
      setPending((ps) => [{ key, url, percent: 0 }, ...ps]);
      try {
        const media = await uploadPhoto(file, {
          limits: limits.data,
          onProgress: (p) =>
            setPending((ps) =>
              ps.map((x) =>
                x.key === key
                  ? { ...x, percent: p.stage === 'uploading' ? p.percent : p.stage === 'processing' ? 100 : 0 }
                  : x,
              ),
            ),
        });
        const collections = filter !== 'all' && filter !== 'shared' ? [filter] : [];
        // new photos are just for you until you share them
        const added = await albumApi.add(media.id, {
          takenOn: dayOf(file.lastModified || Date.now()),
          private: true,
          collections,
        });
        put((a) => ({
          ...a,
          photos: [added, ...a.photos].sort((x, y) => (x.takenOn < y.takenOn ? 1 : x.takenOn > y.takenOn ? -1 : 0)),
        }));
        setFresh((f) => [...f, added.id]);
        kept++;
      } catch (e) {
        say(errorCode(e) === 'album_full' ? describeError(e) : `That photo could not go in: ${describeError(e)}`);
      } finally {
        URL.revokeObjectURL(url);
        setPending((ps) => ps.filter((x) => x.key !== key));
      }
    }
    if (kept)
      say(
        kept === 1
          ? 'In your album, just for you. Open it and tap “Share with friends” when you’re ready.'
          : `${kept} photos in your album, just for you. Share the ones you like.`,
      );
    void qc.invalidateQueries({ queryKey: albumKey(who) });
  };

  if (isPending) return <Waiting as="photos" className="mt-6" />;
  if (error || !data) {
    const notFriends = errorCode(error) === 'not_friends';
    return (
      <div className="mt-6">
        {embedded ? null : <AlbumHeader who={who} album={data} />}
        {notFriends ? <ForFriends who={who} /> : <DidNotLoad error={error} again={refetch} />}
      </div>
    );
  }

  // how every photo in the grid behaves: open on tap; yours also open quick options (hold, or the ⋮)
  const grid = {
    mine,
    fresh,
    onOpen: (p: AlbumPhoto) => openPhoto(p.id),
    onHold: owner ? (p: AlbumPhoto) => setHeld({ photo: p, sheet: 'menu' }) : undefined,
    onMenu: mine ? (p: AlbumPhoto) => setHeld({ photo: p, sheet: 'menu', dots: true }) : undefined,
  };
  const viewer: ViewerPhoto[] = shown.map((p) => ({
    key: p.id,
    ...viewerSource(p.photo.variants),
    alt: p.photo.alt_text || p.words || `A photo from ${dayLabel(p.takenOn)}`,
  }));
  const shelves = [
    { id: 'all', name: 'All photos', photos: all },
    ...data.collections
      .map((c) => ({ id: c.id, name: c.name, photos: all.filter((p) => p.collections.includes(c.id)) }))
      .filter((c) => !preview || c.photos.length),
    // your own album: the photos your friends can see, so one is easy to find and make just yours again
    ...(mine && sharedOnes.length ? [{ id: 'shared', name: 'Shared', photos: sharedOnes }] : []),
  ];

  return (
    <div className="pb-8">
      {embedded ? null : <AlbumHeader who={who} album={data} />}
      {mine ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/profile"
            search={{ tab: 'album' }}
            className="inline-flex min-h-11 items-center text-[15px] font-bold text-link"
          >
            Your profile
          </Link>
          {data.photos.length ? (
            <button
              type="button"
              onClick={() => pick.current?.click()}
              className="nm-press inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]"
            >
              + Add photos
            </button>
          ) : null}
        </div>
      ) : null}

      {owner ? (
        <input
          ref={pick}
          type="file"
          multiple
          hidden
          aria-label="Choose photos for your album"
          accept={(limits.data?.content_types ?? ['image/jpeg', 'image/png', 'image/webp', 'image/heic']).join(',')}
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = '';
          }}
        />
      ) : null}
      {mine ? <PhonePictures /> : null}

      {memory ? <OnThisDay memory={memory} onOpen={() => openPhoto(memory.item.id)} /> : null}

      {all.length > 1 ? (
        <button
          type="button"
          onClick={() => {
            setFilter('all');
            const p = all[Math.floor(Math.random() * all.length)]!;
            const i = all.findIndex((x) => x.id === p.id);
            setSurprise(fromWhen(p.takenOn));
            setOpen(i);
          }}
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-lavender px-4 text-[15px] font-bold text-ink"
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
          >
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" />
            <circle cx="12" cy="12" r="1.3" fill="currentColor" />
            <circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" />
          </svg>
          Surprise me
        </button>
      ) : null}

      {all.length > 0 && shelves.length > 1 ? (
        <section aria-label="Collections" className="mt-4">
          <h2 className="nm-heading">Collections</h2>
          <Shelves
            shelves={shelves}
            filter={filter}
            onPick={(c, on) =>
              owner && c.id !== 'all' && c.id !== 'shared'
                ? setShelf(c.id)
                : setFilter(on && c.id !== 'all' ? 'all' : c.id)
            }
          />
          {shelfCollection && owner ? (
            <CollectionSheet
              key={shelfCollection.id}
              open
              startAdding={adding}
              onClose={() => {
                setShelf(null);
                setAdding(false);
              }}
              who={who}
              album={data}
              collection={shelfCollection}
              showing={filter === shelfCollection.id}
              onShow={(on) => setFilter(on ? shelfCollection.id : 'all')}
              onFromPhone={() => {
                setFilter(shelfCollection.id);
                pick.current?.click();
              }}
            />
          ) : null}
        </section>
      ) : null}

      <PendingPhotos pending={pending} />

      {all.length === 0 && !pending.length ? (
        !owner ? (
          <EmptyPage art="album" line={`${data.owner.name} hasn’t shared a photo yet`}>
            <Link to="/letters/new" search={{ to: data.owner.id }} className={emptyLinkQuiet}>
              Write to {data.owner.name}
            </Link>
          </EmptyPage>
        ) : preview && data.photos.length ? (
          // your profile, as friends see it: you have photos, but none they can see
          <EmptyPage art="album" line="Your photos are just for you">
            <Link to="/journal" search={{ tab: 'album' }} className={emptyLink}>
              Choose some to share
            </Link>
          </EmptyPage>
        ) : (
          <EmptyPage art="album" line="Your first photo goes here">
            <Button onClick={() => pick.current?.click()}>Add photos</Button>
          </EmptyPage>
        )
      ) : null}
      {all.length > 0 && shown.length === 0 ? (
        <EmptyPage art="album" line="This one’s waiting for photos">
          {mine && filter !== 'shared' ? (
            <Button
              onClick={() => {
                setAdding(true);
                setShelf(filter);
              }}
            >
              Add photos
            </Button>
          ) : null}
        </EmptyPage>
      ) : null}

      {pinned.length ? <PhotoSection title="Pinned" photos={pinned} {...grid} /> : null}

      {months.map((m) => (
        <PhotoSection key={m.title} title={m.title} photos={m.items} sticky {...grid} />
      ))}

      <PhotoViewer
        photos={viewer}
        index={open}
        onIndex={(i) => {
          setOpen(i);
          setSurprise('');
        }}
        title={(_, i) => {
          const p = shown[i];
          return p ? (
            <>
              {dayLabel(p.takenOn)}
              {surprise ? (
                <span className="ml-2 rounded-full bg-mustard px-2 py-0.5 font-hand text-lg text-ink">{surprise}</span>
              ) : null}
            </>
          ) : null;
        }}
        footer={(_, i) => {
          const p = shown[i];
          return p ? <AlbumFooter who={who} album={data} photo={p} preview={preview && !owner} /> : null;
        }}
      />
      {heldPhoto && owner ? (
        <>
          <QuickMenu
            open={held?.sheet === 'menu'}
            onClose={() => setHeld((h) => (h?.sheet === 'menu' ? null : h))}
            title={dayLabel(heldPhoto.takenOn)}
            actions={[
              ...(held?.dots ? [] : [{ label: 'Open', onSelect: () => openPhoto(heldPhoto.id) }]),
              {
                label: heldPhoto.private ? 'Share with friends' : 'Make it just me',
                onSelect: () =>
                  void quickEdit(
                    heldPhoto.id,
                    { private: !heldPhoto.private },
                    heldPhoto.private ? 'Shared with your friends.' : 'Just for you now.',
                  ),
              },
              { label: 'Put it in a collection', onSelect: () => setHeld({ photo: heldPhoto, sheet: 'collect' }) },
              {
                label: heldPhoto.pinned ? 'Unpin' : 'Pin to the top',
                onSelect: () =>
                  void quickEdit(
                    heldPhoto.id,
                    { pinned: !heldPhoto.pinned },
                    heldPhoto.pinned ? 'Unpinned.' : 'Pinned to the top.',
                  ),
              },
              { label: 'Delete', danger: true, onSelect: () => setHeld({ photo: heldPhoto, sheet: 'delete' }) },
            ]}
          />
          <CollectSheet
            open={held?.sheet === 'collect'}
            onClose={() => setHeld(null)}
            album={data}
            photo={heldPhoto}
            onEdit={(e, done) => quickEdit(heldPhoto.id, e, done)}
            onNew={(c) => put((a) => ({ ...a, collections: [...a.collections, c] }))}
          />
          <DeletePhotoSheet open={held?.sheet === 'delete'} onClose={() => setHeld(null)} who={who} photo={heldPhoto} />
        </>
      ) : null}
    </div>
  );
}

/** Someone's album before you're friends: what it is, and the way in if you share a space. */
function ForFriends({ who }: { who: string }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: card } = useQuery({ queryKey: ['person', who], queryFn: () => api.personCard(who) });
  const ask = useMutation({
    mutationFn: () => api.askFriend(who),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['person', who] });
      void qc.invalidateQueries({ queryKey: qk.circle });
      void qc.invalidateQueries({ queryKey: albumKey(who) });
      say(r === 'friends' ? 'You are friends now.' : 'Asked. They will see it in their circle.');
    },
    onError: () => say('Could not ask right now.'),
  });
  const canAsk = card?.relation === 'asking' || (card?.relation === 'none' && card.shared.length > 0);
  return (
    <EmptyPage art="album" line="Albums are for friends">
      {canAsk ? (
        <Button disabled={ask.isPending} onClick={() => ask.mutate()}>
          {card.relation === 'asking' ? 'Accept' : 'Ask to be friends'}
        </Button>
      ) : card?.relation === 'asked' ? (
        <p className="nm-muted m-0">You asked to be friends.</p>
      ) : null}
    </EmptyPage>
  );
}
