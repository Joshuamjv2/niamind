import { api as call } from '../http/client';
import { personFromApi, roomFromApi, spaceFromApi, type PersonDto, type RoomDto, type SpaceDto } from './http';
import type { NoReason, Person, Room, Space } from './types';

/** A space as the Niamind team sees it: with how many people and posts are in it. */
export type AdminSpace = Space & {
  memberCount: number;
  postCount: number;
  fromPage: number;
  startedBy?: Person;
  /** when it was sent for approval */
  askedAt?: string;
  /** who asked for `newTitle`, and when */
  renamedBy?: Person;
  renamedAt?: string;
};
/** A number the team can change (photos a day, say), with its safe range. */
export type AppLimit = {
  key: string;
  label: string;
  hint: string;
  value: number;
  default: number;
  min: number;
  max: number;
};
/** One reported thing, for the team: what, why, how many people. Never who reported it. */
export type ReportGroup = {
  kind: 'post' | 'comment' | 'message' | 'letter' | 'person' | 'emoji';
  id: string;
  reasons: string[];
  danger: boolean;
  count: number;
  excerpt: string;
  /** a reported recording: a copy that's there after the room closes */
  voice?: { secs: number; url: string | null } | null;
  /** and of reported pictures */
  pictures?: { url: string; width: number; height: number }[];
  /** whoever wrote it has deleted it since */
  gone?: boolean;
  place: string;
  person: { id: string; name: string; handle: string } | null;
  notes: string[];
  held: boolean;
  first_at: string;
  /** the team only: who reported, so it can reach out */
  reporters?: { id: string; name: string; handle: string }[] | null;
  /** the team only: someone who looks after a space they're in reported it, so it comes first */
  from_keeper?: boolean;
  /** only on the Handled list: what was decided, when, and what can still be undone */
  status?: 'removed' | 'kept' | 'suspended' | 'reached';
  handled_at?: string | null;
  undo?: 'put_back' | 'lift' | null;
};
export type ReportAction = 'remove' | 'keep' | 'suspend' | 'reach-out';
/** A topic as the team sees it: hidden ones too, and how many spaces are about it. */
export type AdminTopic = {
  id: string;
  name: string;
  kind: 'enjoy' | 'life';
  hidden: boolean;
  position: number;
  spaces: number;
};
/** Words people wrote themselves, grouped when spelled nearly the same. */
export type TopicSuggestion = { key: string; words: string; spellings: string[]; people: number; spaces: number };
/** Someone the team looked up. `reports`: things of theirs that were reported; `upheld`: how many were taken down. */
export type AccountInfo = {
  person: Person;
  joined: string;
  posts: number;
  spaces: number;
  reports: number;
  upheld: number;
  on_team: boolean;
  suspended: boolean;
};
/** One of Niamind's own accounts. ready: someone can sign in to it. */
export type OwnAccount = { handle: string; name: string; ready: boolean };
/** Something that broke. `detail` is for whoever fixes it. */
export type Problem = {
  id: string;
  source: 'server' | 'app';
  title: string;
  place: string;
  detail: string;
  times: number;
  last_at: string;
};
export type Problems = { to_look_at: Problem[]; fixed: { id: string; title: string; by: string; at: string }[] };
/** One thing someone on the team did, in words. */
export type TeamAction = { id: string; by: string; did: string; place: string; at: string };
/** Someone on the Niamind team. */
export type TeamMember = {
  name: string;
  handle: string;
  you: boolean;
  /** they have two-step sign-in set up */ two_step?: boolean;
};

export type PeopleShown = 'everyone' | 'reported' | 'suspended';
export const PEOPLE_PAGE = 40;

const enc = encodeURIComponent;

/** The team's tools. The server answers 404 to anyone else. */
export const adminApi = {
  spaces: async (): Promise<AdminSpace[]> =>
    (
      await call<
        (SpaceDto & {
          member_count: number;
          post_count: number;
          from_page?: number;
          started_by?: PersonDto | null;
          asked_at?: string | null;
          renamed_by?: PersonDto | null;
          renamed_at?: string | null;
        })[]
      >('/v1/admin/spaces')
    ).map((s) => ({
      ...spaceFromApi(s),
      memberCount: s.member_count,
      postCount: s.post_count,
      fromPage: s.from_page ?? 0,
      ...(s.started_by ? { startedBy: personFromApi(s.started_by) } : {}),
      ...(s.asked_at ? { askedAt: s.asked_at } : {}),
      ...(s.renamed_by ? { renamedBy: personFromApi(s.renamed_by) } : {}),
      ...(s.renamed_at ? { renamedAt: s.renamed_at } : {}),
    })),
  /** every room on now or coming up; private ones too (never who's in them, or their code) */
  rooms: async (): Promise<Room[]> => (await call<RoomDto[]>('/v1/admin/rooms')).map(roomFromApi),
  /** do new spaces and new names wait for the team? */
  approving: () => call<{ on: boolean }>('/v1/admin/approving'),
  setApproving: (on: boolean) => call<{ on: boolean }>('/v1/admin/approving', { method: 'PUT', body: { on } }),
  approve: (space: string) => call<void>(`/v1/admin/spaces/${enc(space)}/approve`, { method: 'POST' }),
  sayNo: (space: string, reason: NoReason, words: string) =>
    call<void>(`/v1/admin/spaces/${enc(space)}/say-no`, { method: 'POST', body: { reason, words } }),
  /** a new name for an open space */
  answerName: (space: string, name: string, yes: boolean) =>
    call<void>(`/v1/admin/spaces/${enc(space)}/name/${yes ? 'approve' : 'say-no'}`, { method: 'POST', body: { name } }),
  team: () => call<TeamMember[]>('/v1/admin/team'),
  addToTeam: (handle: string) => call<void>('/v1/admin/team', { method: 'POST', body: { handle } }),
  removeFromTeam: (handle: string) =>
    call<void>(`/v1/admin/team/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
  ownAccounts: () => call<OwnAccount[]>('/v1/admin/team/accounts'),
  /** people already called Niamind, from before that name was kept for us */
  pretending: () => call<{ handle: string; name: string }[]>('/v1/admin/team/accounts/pretending'),
  setUpOwn: (body: { handle: string; name: string; email: string }) =>
    call<void>('/v1/admin/team/accounts', { method: 'POST', body }),
  addKeeper: (space: string, handle: string) =>
    call<void>(`/v1/admin/spaces/${enc(space)}/keepers`, { method: 'POST', body: { handle } }),
  /** Any space, with everything in it. */
  deleteSpace: (space: string) => call<void>(`/v1/spaces/${enc(space)}`, { method: 'DELETE' }),
  problems: () => call<Problems>('/v1/admin/problems'),
  fixed: (id: string) => call<void>(`/v1/admin/problems/${enc(id)}/fixed`, { method: 'POST' }),
  /** what the team did, newest first; `before`: the last one already shown */
  log: (before?: string) =>
    call<{ actions: TeamAction[]; more: boolean }>(`/v1/admin/log${before ? `?before=${enc(before)}` : ''}`),
  limits: () => call<AppLimit[]>('/v1/admin/limits'),
  /** Change some limits; they apply at once. Answers with all of them. */
  setLimits: (values: Record<string, number>) =>
    call<AppLimit[]>('/v1/admin/limits', { method: 'PUT', body: { values } }),
  reports: () => call<ReportGroup[]>('/v1/admin/reports'),
  topics: () => call<AdminTopic[]>('/v1/admin/topics'),
  addTopic: (name: string, kind: 'enjoy' | 'life') =>
    call<{ id: string }>('/v1/admin/topics', { method: 'POST', body: { name, kind } }),
  editTopic: (slug: string, e: { name?: string; hidden?: boolean; kind?: 'enjoy' | 'life' }) =>
    call<void>(`/v1/admin/topics/${enc(slug)}`, { method: 'PATCH', body: e }),
  suggestions: () => call<TopicSuggestion[]>('/v1/admin/topics/suggestions'),
  mergeSuggestion: (spellings: string[], into: string) =>
    call<void>('/v1/admin/topics/suggestions/merge', { method: 'POST', body: { spellings, into } }),
  addSuggestion: (spellings: string[], name: string, kind: 'enjoy' | 'life') =>
    call<{ id: string }>('/v1/admin/topics/suggestions/add', { method: 'POST', body: { spellings, name, kind } }),
  dismissSuggestion: (spellings: string[]) =>
    call<void>('/v1/admin/topics/suggestions/dismiss', { method: 'POST', body: { spellings } }),
  /** a space's keepers: reported posts and comments in it (never who reported) */
  spaceReports: (slug: string) => call<ReportGroup[]>(`/v1/spaces/${enc(slug)}/reports`),
  actOnSpaceReport: (slug: string, g: Pick<ReportGroup, 'kind' | 'id'>, action: 'remove' | 'keep') =>
    call<void>(`/v1/spaces/${enc(slug)}/reports/${g.kind}/${enc(g.id)}/${action}`, { method: 'POST' }),
  actOnReport: (g: Pick<ReportGroup, 'kind' | 'id'>, action: ReportAction) =>
    call<void>(`/v1/admin/reports/${g.kind}/${enc(g.id)}/${action}`, { method: 'POST' }),
  /** deleted for good, our copies too: nothing to put back */
  wipeReported: (g: Pick<ReportGroup, 'kind' | 'id'>) =>
    call<void>(`/v1/admin/reports/${g.kind}/${enc(g.id)}/wipe`, { method: 'POST' }),
  /** what the team decided in the last 60 days, newest first */
  handled: () => call<ReportGroup[]>('/v1/admin/reports/handled'),
  /** put_back: a removed post or comment returns as it was (30 days); lift: a suspension ends */
  undo: (g: Pick<ReportGroup, 'kind' | 'id'>, how: 'put_back' | 'lift') =>
    call<void>(`/v1/admin/reports/${g.kind}/${enc(g.id)}/${how === 'put_back' ? 'put-back' : 'lift'}`, {
      method: 'POST',
    }),
  /** everyone, newest first, PEOPLE_PAGE at a time; or those whose name or handle starts with q */
  people: async ({
    q = '',
    show = 'everyone',
    after,
  }: {
    q?: string;
    show?: PeopleShown;
    after?: string | undefined;
  }) =>
    (
      await call<(Omit<AccountInfo, 'person'> & { person: PersonDto })[]>(
        `/v1/admin/people?${new URLSearchParams({ ...(q ? { q } : {}), show, ...(after ? { after } : {}) }).toString()}`,
      )
    ).map((a) => ({ ...a, person: personFromApi(a.person) })),
  suspend: (handle: string) =>
    call<void>(`/v1/admin/people/${enc(handle.replace(/^@/, ''))}/suspend`, { method: 'POST' }),
  lift: (handle: string) => call<void>(`/v1/admin/people/${enc(handle.replace(/^@/, ''))}/lift`, { method: 'POST' }),
  /** Their account and everything that is theirs, for good. Not someone on the team. */
  deleteAccount: (handle: string) =>
    call<void>(`/v1/admin/people/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
  removeKeeper: (space: string, handle: string) =>
    call<void>(`/v1/admin/spaces/${enc(space)}/keepers/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
};
