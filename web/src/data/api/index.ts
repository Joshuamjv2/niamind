import { mockApi } from './mockDb';
import { httpApi } from './http';
import { env } from '@/lib/env';
import { isApiError } from '../http/errors';
import type { NiamindApi } from './contract';

export { clock } from './clock';
export * from './types';
export { FEED_PAGE } from './feedPage';
export type { NiamindApi } from './contract';
/**
 * The one place the app talks to the server: the FastAPI backend (http.ts), or the in-memory mock for tests and
 * VITE_MOCK_DATA / VITE_USE_MOCKS. Both implement the same NiamindApi.
 */
export const api: NiamindApi = env.mockData ? mockApi : httpApi;
// Real mode talks only to the API: no sample data mixed in.

/** The stable code of a failed call: the server's error code, or the mock's Error(code). Screens turn codes into words. */
export function errorCode(e: unknown): string {
  return isApiError(e) ? e.code : e instanceof Error ? e.message : 'error';
}

export const qk = {
  spaces: ['spaces'] as const,
  findSpaces: (q: string) => ['spaces', 'find', q] as const,
  space: (id: string) => ['spaces', 'one', id] as const,
  feed: (space: string, muted: string) => ['feed', space, muted] as const,
  circle: ['circle'] as const,
  /** under 'circle', so the live "your circle changed" nudge refreshes it too */
  sentToMe: ['circle', 'sent'] as const,
  sentPost: (sendId: string) => ['sent', sendId] as const,
  sentTo: (postId: string) => ['sentTo', postId] as const,
  letters: ['letters'] as const,
  letter: (id: string) => ['letter', id] as const,
  stamps: ['me', 'stamps'] as const,
  comments: (postId: string) => ['comments', postId] as const,
  myPosts: ['me', 'posts'] as const,
  post: (id: string) => ['post', id] as const,
  kept: ['feed', 'kept'] as const,
  rooms: ['rooms'] as const,
  friendsIn: (space: string) => ['spaces', 'friends', space] as const,
  room: (id: string) => ['room', id] as const,
  currentRoom: ['me', 'room'] as const,
  updates: ['updates'] as const,
  updatesNew: ['updates', 'new'] as const,
};
