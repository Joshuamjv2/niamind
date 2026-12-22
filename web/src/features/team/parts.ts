/** The screens behind the Team page's list. */
export const TEAM_PARTS = {
  approve: 'Spaces to approve',
  reports: 'Reports',
  problems: 'Problems',
  spaces: 'Spaces',
  people: 'People',
  topics: 'Topics',
  limits: 'Photo limits',
  us: 'Who’s on it',
  log: 'What the team did',
} as const;
export type TeamPart = keyof typeof TEAM_PARTS;
export const isTeamPart = (s: string): s is TeamPart => s in TEAM_PARTS;
