import { useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCode } from '@/data/api';
import { albumApi, albumKey, type Album, type AlbumPhoto } from '@/data/api/album';
import { mediaApi } from '@/data/api/media';
import { describeError } from '@/features/auth/messages';
import { Photo } from '@/features/media/Photo';
import { uploadPhoto } from '@/features/media/upload';
import { PhotoViewer, viewerSource, type ViewerPhoto } from '@/ui/PhotoViewer';
import { Avatar, Button, Dot, QuickMenu, Sheet, useLongPress, useToast } from '@/ui';
import { BackIcon } from '@/app/shell/icons';
import { byMonth, dayLabel, dayOf, fromWhen, onThisDay } from './dates';
import { AlbumFooter, CollectSheet, DeletePhotoSheet } from './AlbumFooter';
import { PhonePictures } from './PhonePictures';

type Filter = 'all' | 'just-me' | string;
type Pending = { key: string; url: string; percent: number };

const LockIcon = ({ size = 12 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

/** A small fanned stack of up to three photos: how a collection looks on the shelf. */
function Stack({ photos }: { photos: AlbumPhoto[] }) {
  const tilt = [-7, 5, -2];
  const top = photos.slice(0, 3).reverse();
  return (
    <span className="relative block h-[88px] w-[96px]" aria-hidden="true">
      {top.length === 0 ? <span className="absolute inset-x-2 inset-y-1.5 grid place-items-center rounded-xl border-2 border-dashed border-line text-2xl text-muted">+</span> : null}
      {top.map((p, i) => (
        <span
          key={p.id}
          className="absolute left-3.5 top-1 block size-[66px] rounded-lg bg-paper p-1 shadow-[0_3px_8px_rgba(27,34,64,.18)]"
          style={{ transform: `rotate(${tilt[3 - top.length + i]}deg)`, top: 4 + i * 2 }}
        >
          <Photo media={p.photo} ratio="1 / 1" sizes="66px" alt="" frameless rounded="rounded-md" />
        </span>
      ))}
    </span>
  );
}

/** Your album (who = 'me') or a friend's. Only friends see an album, and never the photos kept "just me". */
/** `preview`: your own album exactly as a friend sees it (no photos kept just for you, no controls). */
export function AlbumScreen({ who, embedded = false, preview = false }: { who: string; embedded?: boolean; preview?: boolean }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data, isPending, error } = useQuery({ queryKey: albumKey(who), queryFn: () => albumApi.get(who), retry: (n, e) => errorCode(e) !== 'not_friends' && n < 2 });
  const limits = useQuery({ queryKey: ['media', 'limits'], queryFn: mediaApi.limits, staleTime: 10 * 60_000, retry: 1, enabled: who === 'me' });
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
    () => (filter === 'all' ? all : filter === 'just-me' ? all.filter((p) => p.private) : all.filter((p) => p.collections.includes(filter))),
    [all, filter],
  );
  const months = byMonth(shown);
  const memory = mine && filter === 'all' ? onThisDay(all) : null;
  const justMe = all.filter((p) => p.private);

  const put = (fn: (a: Album) => Album) => qc.setQueryData<Album>(albumKey(who), (a) => (a ? fn(a) : a));
  const picked = data?.collections.find((c) => c.id === filter);
  const [sharing, setSharing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [held, setHeld] = useState<{ photo: AlbumPhoto; sheet: null | 'menu' | 'collect' | 'delete' } | null>(null);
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
  const removeCollection = async () => {
    if (!picked) return;
    setSharing(true);
    try {
      await albumApi.removeCollection(picked.id);
      put((a) => ({ ...a, collections: a.collections.filter((c) => c.id !== picked.id), photos: a.photos.map((p) => ({ ...p, collections: p.collections.filter((c) => c !== picked.id) })) }));
      setFilter('all');
      setDropping(false);
      say(`${picked.name} is gone. Its photos are still in your album.`);
    } catch (e) {
      say(describeError(e));
    } finally {
      setSharing(false);
    }
  };
  // a whole collection at once: every photo in it, and any added later
  const shareCollection = async (on: boolean) => {
    if (!picked) return;
    setSharing(true);
    try {
      const c = await albumApi.editCollection(picked.id, { shared: on });
      put((a) => ({
        ...a,
        collections: a.collections.map((x) => (x.id === c.id ? c : x)),
        photos: a.photos.map((p) => (p.collections.includes(c.id) ? { ...p, private: !on } : p)),
      }));
      say(on ? `${c.name} is shared with your friends.` : `${c.name} is just for you now.`);
    } catch (e) {
      say(describeError(e));
    } finally {
      setSharing(false);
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
          onProgress: (p) => setPending((ps) => ps.map((x) => (x.key === key ? { ...x, percent: p.stage === 'uploading' ? p.percent : p.stage === 'processing' ? 100 : 0 } : x))),
        });
        const collections = filter !== 'all' && filter !== 'just-me' ? [filter] : [];
        // new photos are just for you until you share them
        const added = await albumApi.add(media.id, { takenOn: dayOf(file.lastModified || Date.now()), private: true, collections });
        put((a) => ({ ...a, photos: [added, ...a.photos].sort((x, y) => (x.takenOn < y.takenOn ? 1 : x.takenOn > y.takenOn ? -1 : 0)) }));
        setFresh((f) => [...f, added.id]);
        kept++;
      } catch (e) {
        say(errorCode(e) === 'album_full' ? describeError(e) : `That photo could not go in: ${describeError(e)}`);
      } finally {
        URL.revokeObjectURL(url);
        setPending((ps) => ps.filter((x) => x.key !== key));
      }
    }
    if (kept) say(kept === 1 ? 'In your album, just for you. Open it and tap “Share with friends” when you’re ready.' : `${kept} photos in your album, just for you. Share the ones you like.`);
    void qc.invalidateQueries({ queryKey: albumKey(who) });
  };

  if (isPending) return <p className="nm-muted mt-6">One moment…</p>;
  if (error || !data) {
    const notFriends = errorCode(error) === 'not_friends';
    return (
      <div className="mt-6">
        {embedded ? null : <Header who={who} album={data} />}
        <p className="mt-4">{notFriends ? 'Only friends see each other’s albums.' : 'We could not open this album right now.'}</p>
      </div>
    );
  }

  const viewer: ViewerPhoto[] = shown.map((p) => ({ key: p.id, ...viewerSource(p.photo.variants), alt: p.photo.alt_text || p.words || `A photo from ${dayLabel(p.takenOn)}` }));
  const shelves = [
    { id: 'all', name: 'All photos', photos: all },
    ...data.collections.map((c) => ({ id: c.id, name: c.name, photos: all.filter((p) => p.collections.includes(c.id)) })).filter((c) => !preview || c.photos.length),
    ...(mine && justMe.length ? [{ id: 'just-me', name: 'Just me', photos: justMe }] : []),
  ];

  return (
    <div className="pb-8">
      {embedded ? null : <Header who={who} album={data} />}
      {mine ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <Link to="/profile" className="inline-flex min-h-11 items-center text-[15px] font-bold text-link">Your profile</Link>
          <button
            type="button"
            onClick={() => pick.current?.click()}
            className="nm-press inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]"
          >
            + Add photos
          </button>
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
        </div>
      ) : null}

      {mine ? <PhonePictures /> : null}

      {memory ? (
        <section aria-label="On this day" className="mt-4 flex items-center gap-4 rounded-3xl border-[1.5px] border-ink bg-butter p-3.5 shadow-[3px_3px_0_var(--color-line)]">
          <button type="button" onClick={() => openPhoto(memory.item.id)} aria-label="Open the photo from this day" className="w-[104px] flex-none -rotate-3 bg-paper p-1.5 pb-4 shadow-[0_6px_14px_rgba(27,34,64,.18)]">
            <Photo media={memory.item.photo} ratio="1 / 1" sizes="96px" alt="" frameless rounded="rounded-none" />
          </button>
          <div className="min-w-0">
            <p className="nm-label text-[26px]">{memory.years === 1 ? 'a year ago today' : `${memory.years} years ago today`}</p>
            <p className="m-0 mt-1.5 text-sm text-muted">{dayLabel(memory.item.takenOn)}{memory.item.words ? ` · ${memory.item.words}` : ''}</p>
            <button type="button" onClick={() => openPhoto(memory.item.id)} className="mt-2 inline-flex min-h-10 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink">Have a look</button>
          </div>
        </section>
      ) : null}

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
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" /></svg>
          Surprise me
        </button>
      ) : null}

      {all.length > 0 && shelves.length > 1 ? (
        <section aria-label="Collections" className="mt-4">
          <h2 className="nm-heading">Collections</h2>
          <ul className="m-0 -mx-1 mt-1 flex list-none gap-3 overflow-x-auto px-1 pb-2 pt-1">
            {shelves.map((c) => {
              const on = filter === c.id;
              return (
                <li key={c.id} className="flex-none">
                  <button type="button" aria-pressed={on} onClick={() => setFilter(on && c.id !== 'all' ? 'all' : c.id)} className="block w-[96px] text-left text-ink">
                    <Stack photos={c.photos} />
                    <span className={`mt-1 line-clamp-2 block text-sm font-extrabold leading-tight ${on ? 'underline decoration-mustard decoration-[3px] underline-offset-4' : ''}`}>{c.name}</span>
                    <span className="block text-xs font-bold text-muted">{c.photos.length} {c.photos.length === 1 ? 'photo' : 'photos'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {picked && owner ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-bold">{picked.name}</span>
              <button
                type="button"
                disabled={sharing}
                onClick={() => void shareCollection(!picked.shared)}
                className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-ink disabled:opacity-60"
              >
                {picked.shared ? 'Make it just me' : 'Share with friends'}
              </button>
              <button type="button" disabled={sharing} onClick={() => setDropping(true)} className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-sm font-bold text-rust-deep disabled:opacity-60">
                Delete collection
              </button>
              <Sheet open={dropping} onClose={() => setDropping(false)} title={`Delete ${picked.name}?`}>
                <div className="flex gap-2.5">
                  <Button variant="secondary" className="flex-1" onClick={() => setDropping(false)}>Keep it</Button>
                  <Button className="flex-1 !bg-rust-deep" disabled={sharing} onClick={() => void removeCollection()}>Delete</Button>
                </div>
              </Sheet>
            </div>
          ) : null}
        </section>
      ) : null}

      {pending.length ? (
        <div className="mt-4 grid grid-cols-3 gap-1 md:grid-cols-4">
          {pending.map((p) => (
            <div key={p.key} className="relative aspect-square overflow-hidden rounded-lg bg-sand" role="status" aria-label="Adding a photo">
              <img src={p.url} alt="" className="size-full object-cover opacity-50" />
              <span className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden rounded-full bg-paper/80">
                <span className="block h-full bg-teal transition-[width]" style={{ width: `${p.percent}%` }} />
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {all.length === 0 && !pending.length ? (
        <div className="mt-6 rounded-3xl border-[1.5px] border-dashed border-line p-6 text-center">
          <p className="m-0 mt-2 text-[15px] text-muted">
            {mine ? 'No photos yet.' : 'No shared photos yet.'}
          </p>
        </div>
      ) : null}
      {all.length > 0 && shown.length === 0 ? (
        <p className="mt-4 text-center text-[15px] text-muted">Nothing in here yet.</p>
      ) : null}

      {months.map((m) => (
        <section key={m.title} aria-label={m.title} className="mt-3">
          <h2 className="sticky top-0 z-[2] m-0 -mx-1 flex items-baseline justify-between bg-cream/95 px-1 py-2 backdrop-blur">
            <span className="font-display text-lg font-extrabold">{m.title}</span>
            <span className="text-[13px] font-bold text-muted">{m.items.length} {m.items.length === 1 ? 'photo' : 'photos'}</span>
          </h2>
          <ul className="m-0 grid list-none grid-cols-3 gap-1 p-0 md:grid-cols-4">
            {m.items.map((p) => (
              <GridPhoto key={p.id} p={p} mine={mine} fresh={fresh.includes(p.id)} onOpen={() => openPhoto(p.id)} onHold={owner ? () => setHeld({ photo: p, sheet: 'menu' }) : undefined} />
            ))}
          </ul>
        </section>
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
          return p ? <>{dayLabel(p.takenOn)}{surprise ? <span className="ml-2 rounded-full bg-mustard px-2 py-0.5 font-hand text-lg text-ink">{surprise}</span> : null}</> : null;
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
              { label: 'Open', onSelect: () => openPhoto(heldPhoto.id) },
              {
                label: heldPhoto.private ? 'Share with friends' : 'Make it just me',
                onSelect: () => void quickEdit(heldPhoto.id, { private: !heldPhoto.private }, heldPhoto.private ? 'Shared with your friends.' : 'Just for you now.'),
              },
              { label: 'Put it in a collection', onSelect: () => setHeld({ photo: heldPhoto, sheet: 'collect' }) },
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

/** One square in the grid. Tap to open; press and hold (your own) for quick options. */
function GridPhoto({ p, mine, fresh, onOpen, onHold }: { p: AlbumPhoto; mine: boolean; fresh: boolean; onOpen: () => void; onHold?: () => void }) {
  const hold = useLongPress(onHold ?? (() => {}));
  return (
    <li className={fresh ? 'nm-pop' : undefined}>
      <button
        type="button"
        onClick={onOpen}
        {...(onHold ? hold : {})}
        aria-label={`Photo from ${dayLabel(p.takenOn)}${p.words ? `: ${p.words}` : ''}${p.private ? ', just for you' : ''}`}
        className="relative block w-full"
      >
        <Photo media={p.photo} ratio="1 / 1" sizes="(min-width: 768px) 180px, 33vw" alt="" frameless rounded="rounded-lg" />
        {p.private ? <span aria-hidden="true" className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-ink/75 text-paper"><LockIcon /></span> : null}
        {p.words ? <span aria-hidden="true" className="absolute bottom-1.5 left-1.5 rounded-full bg-ink/75 px-2 text-xs font-extrabold text-paper">“…”</span> : null}
        {p.newHearts ? <span className="absolute right-1.5 top-1.5"><Dot label="New hearts" /></span> : null}
        {!mine && p.hearted ? <span aria-hidden="true" className="absolute bottom-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-paper/90 text-[13px] text-rust">♥</span> : null}
      </button>
    </li>
  );
}

function Header({ who, album }: { who: string; album: Album | undefined }) {
  const mine = album?.mine ?? who === 'me';
  return (
    <header className="flex items-center gap-2 pt-3.5 md:min-h-12">
      <Link to="/circle" aria-label="Back to your circle" className="-ml-2 grid size-11 flex-none place-items-center text-ink"><BackIcon /></Link>
      {!mine && album ? <Avatar a={album.owner.avatar} label={album.owner.name} size={36} /> : null}
      <h1 className="m-0 font-display text-2xl font-bold tracking-tight">{mine ? 'Your album' : album ? `${album.owner.name}’s album` : 'Album'}</h1>
    </header>
  );
}
