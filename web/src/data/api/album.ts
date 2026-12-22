import { api as call } from '../http/client';
import { useAuth } from '@/features/auth/store';
import type { Media } from './dto';
import type { Person } from './types';

/** One photo in an album. Friends see the photos that are not kept "just me". */
export type AlbumPhoto = {
  id: string;
  photo: Media;
  words: string;
  /** just me: in your album, seen by nobody else */
  private: boolean;
  /** the day it belongs to, YYYY-MM-DD */
  takenOn: string;
  collections: string[];
  /** shows first, in its own row */
  pinned?: boolean;
  /** your own heart */
  hearted: boolean;
  /** your own album only: how many hearts, and how many you have not looked at */
  hearts?: number;
  newHearts?: number;
};
/** `shared`: every photo in it is shared with friends, including ones added later. */
export type AlbumCollection = { id: string; name: string; shared?: boolean; pinned?: boolean };
export type Album = {
  owner: Person;
  mine: boolean;
  photos: AlbumPhoto[];
  collections: AlbumCollection[];
  newHearts: number;
};
export type AlbumEdit = {
  words?: string;
  private?: boolean;
  takenOn?: string;
  collections?: string[];
  pinned?: boolean;
};

type PersonDto = Person;
type PhotoDto = {
  id: string;
  photo: Media;
  words: string;
  private: boolean;
  taken_on: string;
  collections: string[];
  hearted: boolean;
  pinned?: boolean;
  hearts: number | null;
  new_hearts: number | null;
};
type AlbumDto = {
  owner: PersonDto;
  mine: boolean;
  photos: PhotoDto[];
  collections: AlbumCollection[];
  new_hearts: number | null;
};

const enc = encodeURIComponent;
const me = () => useAuth.getState().user?.id;

const photo = (p: PhotoDto): AlbumPhoto => ({
  id: p.id,
  photo: p.photo,
  words: p.words,
  private: p.private,
  takenOn: p.taken_on,
  collections: p.collections,
  hearted: p.hearted,
  pinned: !!p.pinned,
  ...(p.hearts !== null ? { hearts: p.hearts } : {}),
  ...(p.new_hearts !== null ? { newHearts: p.new_hearts } : {}),
});
const album = (a: AlbumDto): Album => ({
  owner: { ...a.owner, id: a.mine ? 'me' : a.owner.id },
  mine: a.mine,
  photos: a.photos.map(photo),
  collections: a.collections,
  newHearts: a.new_hearts ?? 0,
});
const edits = (e: AlbumEdit) => ({
  ...(e.words !== undefined ? { words: e.words } : {}),
  ...(e.private !== undefined ? { private: e.private } : {}),
  ...(e.takenOn !== undefined ? { taken_on: e.takenOn } : {}),
  ...(e.collections !== undefined ? { collections: e.collections } : {}),
  ...(e.pinned !== undefined ? { pinned: e.pinned } : {}),
});

export const albumKey = (who: string) => ['album', who] as const;

/** The album on your profile. Only your friends see it; hearts are private, like on posts. */
export const albumApi = {
  /** yours ('me'), or a friend's: anyone else gets the error code not_friends */
  get: async (who: string): Promise<Album> =>
    album(await call<AlbumDto>(who === 'me' || who === me() ? '/v1/album' : `/v1/people/${enc(who)}/album`)),
  add: async (mediaId: string, e: AlbumEdit = {}): Promise<AlbumPhoto> =>
    photo(await call<PhotoDto>('/v1/album', { method: 'POST', body: { media_id: mediaId, ...edits(e) } })),
  edit: async (id: string, e: AlbumEdit): Promise<AlbumPhoto> =>
    photo(await call<PhotoDto>(`/v1/album/${enc(id)}`, { method: 'PATCH', body: edits(e) })),
  remove: (id: string) => call<void>(`/v1/album/${enc(id)}`, { method: 'DELETE' }),
  heart: (id: string, on: boolean) => call<void>(`/v1/album/${enc(id)}/heart`, { method: on ? 'PUT' : 'DELETE' }),
  /** who hearted one of your photos, newest first; looking marks them seen */
  hearters: async (id: string): Promise<Person[]> =>
    (await call<{ people: Person[] }>(`/v1/album/${enc(id)}/hearts`)).people,
  addCollection: (name: string) => call<AlbumCollection>('/v1/album/collections', { method: 'POST', body: { name } }),
  /** rename it, or share it with friends (every photo in it) / keep it just for you (every photo in it) */
  editCollection: (id: string, e: { name?: string; shared?: boolean; pinned?: boolean }) =>
    call<AlbumCollection>(`/v1/album/collections/${enc(id)}`, { method: 'PATCH', body: e }),
  removeCollection: (id: string) => call<void>(`/v1/album/collections/${enc(id)}`, { method: 'DELETE' }),
};
