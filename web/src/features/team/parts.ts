/** The screens of the Team page: its tabs (with the to-do list as the first), and what their lines open. */
export const TEAM_PARTS = {
  approve: 'Spaces to approve',
  reports: 'Reports',
  problems: 'Problems',
  spaces: 'Spaces',
  people: 'People',
  rooms: 'Rooms',
  more: 'More',
  topics: 'Topics',
  limits: 'Photo limits',
  us: 'Who’s on it',
  log: 'What the team did',
} as const;
export type TeamPart = keyof typeof TEAM_PARTS;
/** these are tabs; the rest open from "To do" or "More" */
export const TEAM_TABS = ['people', 'spaces', 'rooms', 'more'] as const satisfies readonly TeamPart[];
export type TeamTab = (typeof TEAM_TABS)[number];
export const isTeamTab = (s: TeamPart): s is TeamTab => (TEAM_TABS as readonly string[]).includes(s);
export const isTeamPart = (s: string): s is TeamPart => s in TEAM_PARTS;
