import type { ReactNode } from 'react';
import { Link, Navigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { adminApi } from '@/data/api/admin';
import { ago } from '@/data/api/http';
import { BackIcon } from '@/app/shell/icons';
import { useAuth } from '@/features/auth/store';
import { MyTwoStep } from '@/features/twoStep/MyTwoStep';
import { TeamGate } from '@/features/twoStep/TeamGate';
import { TeamApprove } from './TeamApprove';
import { TeamLimits } from './TeamLimits';
import { TeamLine } from './TeamLine';
import { TeamLog, TeamProblems } from './TeamWatch';
import { TeamMembers } from './TeamMembers';
import { TeamOwn } from './TeamOwn';
import { TeamPeople } from './TeamPeople';
import { TeamReports } from './TeamReports';
import { TeamSpaces } from './TeamSpaces';
import { TeamTopics } from './TeamTopics';
import { TEAM_PARTS, isTeamPart, type TeamPart } from './parts';

/**
 * The Niamind team's page: what's waiting for an answer, what the team looks after, and the team itself. Each line
 * opens its own screen. Only the team sees this. The command line is only for the first team member, or if nobody
 * on the team can sign in.
 */
export function TeamScreen() {
  return (
    <Frame title="Niamind team" back={{ to: '/settings', label: 'Back to settings' }}>
      <List />
    </Frame>
  );
}

const SCREENS: Record<TeamPart, () => ReactNode> = {
  approve: TeamApprove,
  reports: TeamReports,
  problems: TeamProblems,
  spaces: TeamSpaces,
  people: TeamPeople,
  topics: TeamTopics,
  limits: TeamLimits,
  us: () => (
    <>
      <TeamMembers />
      <MyTwoStep />
      <TeamOwn />
    </>
  ),
  log: TeamLog,
};

export function TeamPartScreen({ part }: { part: string }) {
  if (!isTeamPart(part)) return <Navigate to="/team" replace />;
  const Screen = SCREENS[part];
  return (
    <Frame title={TEAM_PARTS[part]} back={{ to: '/team', label: 'Back to the team page' }}>
      <Screen />
    </Frame>
  );
}

function Frame({
  title,
  back,
  children,
}: {
  title: string;
  back: { to: '/settings' | '/team'; label: string };
  children: ReactNode;
}) {
  const staff = useAuth((s) => !!s.user?.is_staff);
  if (!staff) return <Navigate to="/" />;
  return (
    <div className="pb-8">
      <header className="flex items-center gap-1.5 pb-2.5 pt-3.5">
        <Link to={back.to} aria-label={back.label} className="-ml-2 grid size-11 flex-none place-items-center text-ink">
          <BackIcon />
        </Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">{title}</h1>
      </header>
      <TeamGate>{children}</TeamGate>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-6 first:mt-1">
      <h2 className="nm-heading mb-2.5 mt-0">{title}</h2>
      <div className="rounded-[20px] border-[1.5px] border-ink bg-paper px-3.5 py-1">{children}</div>
    </section>
  );
}

const some = (names: string[]) => (names.length ? names.join(', ') : 'None');

function List() {
  const { data: spaces } = useQuery({ queryKey: ['admin', 'spaces'], queryFn: adminApi.spaces });
  const { data: approving } = useQuery({ queryKey: ['admin', 'approving'], queryFn: adminApi.approving });
  const { data: reports } = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: adminApi.reports,
    refetchInterval: 60_000,
  });
  const { data: problems } = useQuery({ queryKey: ['admin', 'problems'], queryFn: adminApi.problems });
  const { data: suggested } = useQuery({ queryKey: ['admin', 'topic-suggestions'], queryFn: adminApi.suggestions });
  const { data: limits } = useQuery({ queryKey: ['admin', 'limits'], queryFn: adminApi.limits });
  const { data: team } = useQuery({ queryKey: ['admin', 'team'], queryFn: adminApi.team });
  const { data: log } = useQuery({ queryKey: ['admin', 'log', 'latest'], queryFn: () => adminApi.log() });

  const waiting = spaces?.filter((s) => s.status === 'waiting' || s.newTitle) ?? [];
  const first = reports?.[0];
  const what = {
    post: 'A post',
    comment: 'A comment',
    message: 'A room message',
    letter: 'A letter',
    person: 'Someone',
  };
  const daily = limits?.find((l) => l.key === 'daily_uploads');
  const last = log?.actions[0];
  return (
    <div>
      <Group title="To do">
        <TeamLine
          to="approve"
          bg="bg-peach"
          art={<path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5M9.5 14.5l2 2 3.5-4" />}
          title={TEAM_PARTS.approve}
          under={
            waiting.length || approving?.on !== false
              ? spaces
                ? some(waiting.map((s) => s.newTitle ?? s.title))
                : '…'
              : 'Off: new ones open straight away'
          }
          waiting={waiting.length}
        />
        <TeamLine
          to="reports"
          bg="bg-butter"
          art={<path d="M6 21V4M6 5h11l-2 4 2 4H6" />}
          title={TEAM_PARTS.reports}
          under={
            first
              ? [what[first.kind], first.place && `in ${first.place}`].filter(Boolean).join(' ')
              : reports
                ? 'None'
                : '…'
          }
          waiting={reports?.length}
        />
        <TeamLine
          to="problems"
          bg="bg-lavender"
          art={
            <path d="M12 9v4.5M12 17h.01M10.3 3.9L2.5 17.5a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          }
          title={TEAM_PARTS.problems}
          under={problems ? (problems.to_look_at[0]?.title ?? 'None') : '…'}
          waiting={problems?.to_look_at.length}
        />
      </Group>
      <Group title="Look after">
        <TeamLine
          to="spaces"
          bg="bg-mint"
          art={<path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5" />}
          title={TEAM_PARTS.spaces}
          under={spaces ? `${spaces.length} ${spaces.length === 1 ? 'space' : 'spaces'}` : '…'}
        />
        <TeamLine
          to="people"
          bg="bg-sand"
          art={<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0" />}
          title={TEAM_PARTS.people}
          under="Everyone on Niamind"
        />
        <TeamLine
          to="topics"
          bg="bg-butter"
          art={<path d="M4 4h8l8.5 8.5-7.5 7.5L4 11.5zM8 8h.01" />}
          title={TEAM_PARTS.topics}
          under={suggested?.length ? `${suggested.length} suggested by people` : 'What spaces are about'}
        />
        <TeamLine
          to="limits"
          bg="bg-lavender"
          art={<path d="M4 7h7M15 7h5M4 12h3M11 12h9M4 17h9M17 17h3M13 5v4M9 10v4M15 15v4" />}
          title={TEAM_PARTS.limits}
          under={daily ? `${daily.value} a day` : '…'}
        />
      </Group>
      <Group title="The team">
        <TeamLine
          to="us"
          bg="bg-mint"
          art={
            <path d="M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5a6.5 6.5 0 0 1 13 0M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5a6.5 6.5 0 0 1 3.5 5" />
          }
          title={TEAM_PARTS.us}
          under={team ? team.map((m) => m.name).join(', ') : '…'}
        />
        <TeamLine
          to="log"
          bg="bg-peach"
          art={<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />}
          title={TEAM_PARTS.log}
          under={last ? `${last.by} ${last.did} · ${ago(last.at)}` : log ? 'Nothing yet' : '…'}
        />
      </Group>
    </div>
  );
}
