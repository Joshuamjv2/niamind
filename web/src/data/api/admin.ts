import { api as call } from '../http/client';
import { spaceFromApi, type SpaceDto } from './http';
import type { Space } from './types';

/** A space as the Niamind team sees it: with how many people and posts are in it. */
export type AdminSpace = Space & { memberCount: number; postCount: number; fromPage: number };
/** A number the team can change (photos a day, say), with its safe range. */
export type AppLimit = { key: string; label: string; hint: string; value: number; default: number; min: number; max: number };
/** One reported thing, for the team: what, why, how many people. Never who reported it. */
export type ReportGroup = {
  kind: 'post' | 'comment' | 'message' | 'letter' | 'person'; id: string; reasons: string[]; danger: boolean; count: number;
  excerpt: string; place: string; person: { id: string; name: string; handle: string } | null; notes: string[]; held: boolean; first_at: string;
  /** the team only: who reported, so it can reach out */
  reporters?: { id: string; name: string; handle: string }[] | null;
};
export type ReportAction = 'remove' | 'keep' | 'suspend' | 'reach-out';
/** A topic as the team sees it: hidden ones too, and how many spaces are about it. */
export type AdminTopic = { id: string; name: string; kind: 'enjoy' | 'life'; hidden: boolean; position: number; spaces: number };
/** Words people wrote themselves, grouped when spelled nearly the same. */
export type TopicSuggestion = { key: string; words: string; spellings: string[]; people: number; spaces: number };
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
  reports: () => call<ReportGroup[]>('/v1/admin/reports'),
  topics: () => call<AdminTopic[]>('/v1/admin/topics'),
  addTopic: (name: string, kind: 'enjoy' | 'life') => call<{ id: string }>('/v1/admin/topics', { method: 'POST', body: { name, kind } }),
  editTopic: (slug: string, e: { name?: string; hidden?: boolean; kind?: 'enjoy' | 'life' }) => call<void>(`/v1/admin/topics/${enc(slug)}`, { method: 'PATCH', body: e }),
  suggestions: () => call<TopicSuggestion[]>('/v1/admin/topics/suggestions'),
  mergeSuggestion: (spellings: string[], into: string) => call<void>('/v1/admin/topics/suggestions/merge', { method: 'POST', body: { spellings, into } }),
  addSuggestion: (spellings: string[], name: string, kind: 'enjoy' | 'life') => call<{ id: string }>('/v1/admin/topics/suggestions/add', { method: 'POST', body: { spellings, name, kind } }),
  dismissSuggestion: (spellings: string[]) => call<void>('/v1/admin/topics/suggestions/dismiss', { method: 'POST', body: { spellings } }),
  /** a space's keepers: reported posts and comments in it (never who reported) */
  spaceReports: (slug: string) => call<ReportGroup[]>(`/v1/spaces/${enc(slug)}/reports`),
  actOnSpaceReport: (slug: string, g: Pick<ReportGroup, 'kind' | 'id'>, action: 'remove' | 'keep') =>
    call<void>(`/v1/spaces/${enc(slug)}/reports/${g.kind}/${enc(g.id)}/${action}`, { method: 'POST' }),
  actOnReport: (g: Pick<ReportGroup, 'kind' | 'id'>, action: ReportAction) => call<void>(`/v1/admin/reports/${g.kind}/${enc(g.id)}/${action}`, { method: 'POST' }),
  removeKeeper: (space: string, handle: string) => call<void>(`/v1/admin/spaces/${enc(space)}/keepers/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
};
