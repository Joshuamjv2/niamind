import { api as call } from '../http/client';
import { spaceFromApi, type SpaceDto } from './http';
import type { Space } from './types';

/** A space as the Niamind team sees it: with how many people and posts are in it. */
export type AdminSpace = Space & { memberCount: number; postCount: number; fromPage: number };
/** A number the team can change (photos a day, say), with its safe range. */
export type AppLimit = { key: string; label: string; hint: string; value: number; default: number; min: number; max: number };
/** Someone on the Niamind team. */
export type TeamMember = { name: string; handle: string; you: boolean };

const enc = encodeURIComponent;

/** The team's tools. The server answers 404 to anyone else. */
export const adminApi = {
  spaces: async (): Promise<AdminSpace[]> =>
    (await call<(SpaceDto & { member_count: number; post_count: number; from_page?: number })[]>('/v1/admin/spaces')).map((s) => ({
      ...spaceFromApi(s),
      memberCount: s.member_count,
      postCount: s.post_count,
      fromPage: s.from_page ?? 0,
    })),
  team: () => call<TeamMember[]>('/v1/admin/team'),
  addToTeam: (handle: string) => call<void>('/v1/admin/team', { method: 'POST', body: { handle } }),
  removeFromTeam: (handle: string) => call<void>(`/v1/admin/team/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
  addKeeper: (space: string, handle: string) => call<void>(`/v1/admin/spaces/${enc(space)}/keepers`, { method: 'POST', body: { handle } }),
  /** Any space, with everything in it. */
  deleteSpace: (space: string) => call<void>(`/v1/spaces/${enc(space)}`, { method: 'DELETE' }),
  limits: () => call<AppLimit[]>('/v1/admin/limits'),
  /** Change some limits; they apply at once. Answers with all of them. */
  setLimits: (values: Record<string, number>) => call<AppLimit[]>('/v1/admin/limits', { method: 'PUT', body: { values } }),
  removeKeeper: (space: string, handle: string) => call<void>(`/v1/admin/spaces/${enc(space)}/keepers/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
};
