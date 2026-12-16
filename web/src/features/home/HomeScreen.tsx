import type { ReactNode } from 'react';
import { LiveRooms } from '@/features/rooms/LiveRooms';
import { SpaceTiles } from '@/features/spaces/SpaceTiles';
import { NoteCard } from './NoteCard';
import { JournalWidget } from './JournalWidget';
import { TodayWidget } from './TodayWidget';
import { FriendsWidget } from './FriendsWidget';
import { PostsWidget, hasNews } from './PostsWidget';
import { useMyPosts } from './YourPosts';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="nm-heading m-0">{title}</h2>
      {children}
    </section>
  );
}

/**
 * Home, in the order of a day: you first (your note to self, your journal where you left off, what's to do),
 * then your people, then everything out there. Your posts move up to you when something new happened on them.
 * On wide screens the rooms on now sit on the right instead.
 */
export function HomeScreen() {
  const { data: posts = [] } = useMyPosts();
  const news = hasNews(posts);
  return (
    <div className="pb-4">
      {/* the page's name for screen readers; the logo above already says where you are */}
      <h1 className="sr-only">Home</h1>
      <div className="mt-2 flex flex-col gap-7">
        <Group title="You">
          <NoteCard />
          <JournalWidget />
          <TodayWidget />
          {news ? <PostsWidget /> : null}
        </Group>
        <Group title="Your people">
          <FriendsWidget />
        </Group>
        <Group title="Out there">
          <LiveRooms className="xl:hidden" />
          <SpaceTiles />
          {news ? null : <PostsWidget />}
        </Group>
      </div>
    </div>
  );
}
