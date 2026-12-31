import { useEffect } from 'react';
import { PersonSheet } from '@/features/people/PersonSheet';
import { SafetySheets } from '@/features/safety/SafetySheets';
import { Outlet } from '@tanstack/react-router';
import { TopBar } from './TopBar';
import { TabIsland } from './TabIsland';
import { SideNav } from './SideNav';
import { RightRail } from './RightRail';
import { NotebookSheet } from '@/features/notebook/NotebookSheet';
import { SpacePicker } from '@/features/spaces/SpacePicker';
import { LikersSheet } from '@/features/feed/LikersSheet';
import { JoinRoomSheet } from '@/features/rooms/JoinRoomSheet';
import { OpenRoomSheet } from '@/features/rooms/OpenRoomSheet';
import { RoomBar } from '@/features/rooms/RoomBar';
import { ComposeSheet } from '@/features/compose/ComposeSheet';
import { StartSheet } from '@/features/create/StartSheet';
import { PauseOverlay } from '@/features/create/PauseOverlay';
import { CreateSpaceSheet, EditSpaceSheet, JoinSpaceSheet } from '@/features/spaces/CreateSpaceSheet';
import { forgetRoom, pendingRoom } from '@/features/rooms/pendingRoom';
import { InviteSheet } from '@/features/spaces/InviteSheet';
import { useReminders } from '@/features/journal/useReminders';
import { useQueryClient } from '@tanstack/react-query';
import { startLive, stopLive } from '@/data/live';
import { env } from '@/lib/env';
import { PushSheet } from '@/features/push/PushSheet';
import { usePushHere } from '@/features/push/usePushHere';
import { ConfirmEmailSheet } from '@/features/auth/ConfirmEmail';
import { LockSheet } from '@/features/journal/JournalLock';
import { MoveSheet, useMoveJournal } from '@/features/journal/MoveJournal';
import { keepJournal } from '@/data/journal/keeper';
import { useAuth } from '@/features/auth/store';
import { useTimeZone } from '@/features/auth/useTimeZone';
import { useNavigate } from '@tanstack/react-router';
import { pendingJoin } from '@/features/spaces/pendingJoin';
import { FriendsHereSheet } from '@/features/spaces/FriendsHereSheet';
import { EmojiSheets } from '@/features/emoji/EmojiSheets';

/**
 * Phone: one column with the top bar and the bottom bar.
 * 768px+: navigation moves to a left rail and the column keeps a readable width.
 * 1280px+: a right rail shows what is live and what is waiting.
 */
export function AppShell() {
  useReminders();
  // signed in after tapping Join on a room's or a space's public page: that first
  const navigate = useNavigate();
  useEffect(() => {
    const room = pendingRoom();
    if (room) {
      const { id, ...search } = room;
      forgetRoom();
      return void navigate({ to: '/rooms/$id', params: { id }, search, replace: true });
    }
    const slug = pendingJoin();
    if (slug) void navigate({ to: '/space/$slug', params: { slug }, search: { via: 'page' }, replace: true });
  }, [navigate]);
  // the live connection, while you're signed in and in the app (the demo has no server to connect to)
  const qc = useQueryClient();
  useEffect(() => {
    if (env.mockData) return;
    startLive(qc);
    return () => stopLive();
  }, [qc]);
  // your journal, for as long as you're signed in
  const me = useAuth((s) => s.user?.id);
  useEffect(() => (me ? keepJournal(me) : undefined), [me]);
  useMoveJournal(me);
  usePushHere(me);
  useTimeZone();
  return (
    <div
      className="mx-auto flex h-dvh max-w-[480px] flex-col md:max-w-[1320px] md:flex-row md:justify-center md:gap-6 md:px-4"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <SideNav />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:max-w-[660px]">
        <TopBar />
        <main className="nm-scroll nm-main relative min-h-0 flex-1 px-4 pb-24 pt-2 md:px-2 md:pb-12 md:pt-5">
          <Outlet />
        </main>
      </div>
      <RightRail />
      <TabIsland />
      <NotebookSheet />
      <SpacePicker />
      <LikersSheet />
      <PersonSheet />
      <FriendsHereSheet />
      <EmojiSheets />
      <SafetySheets />
      <JoinRoomSheet />
      <OpenRoomSheet />
      <ComposeSheet />
      <RoomBar />
      <StartSheet />
      <CreateSpaceSheet />
      <InviteSheet />
      <EditSpaceSheet />
      <JoinSpaceSheet />
      <LockSheet />
      <ConfirmEmailSheet />
      <MoveSheet />
      <PushSheet />
      <PauseOverlay />
    </div>
  );
}
