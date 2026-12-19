import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qk, type MyPost } from '@/data/api';
import { clip } from '@/features/journal/dates';
import { useRoomUi } from '@/features/rooms/roomStore';
import { Row, activityText, useMyPosts } from './YourPosts';
import { HomeCard } from './HomeSection';
import type { FoldProps } from './folds';

const MOST = 3;

const gist = (p: MyPost) => (p.kind === 'list' ? p.list?.title : p.kind === 'voice' ? 'A voice note' : p.text) || (p.photos?.length ? 'Photos' : 'A post');
export const hasNews = (posts: MyPost[]) => posts.some((p) => p.newLikes + p.newComments > 0);

/** Your posts, short: newest first, news on top; tap one to see it whole. A new post is one tap away. */
export function PostsWidget({ fold }: { fold: FoldProps }) {
  const compose = useRoomUi((s) => s.compose);
  const { data: posts = [] } = useMyPosts();
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const sorted = [...posts].sort((a, b) => Number(b.newLikes + b.newComments > 0) - Number(a.newLikes + a.newComments > 0));
  const shown = all ? sorted : sorted.slice(0, MOST);

  return (
    <HomeCard
      label="Your posts"
      {...fold}
      badge={posts.length || undefined}
      dot={hasNews(posts)}
      action={
        <button type="button" onClick={() => compose()} className="nm-press my-1.5 inline-flex min-h-11 flex-none items-center rounded-full border-[1.5px] border-ink bg-teal px-4 text-sm font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]">
          + New post
        </button>
      }
    >
      {posts.length === 0 ? <p className="nm-muted m-0 text-[15px]">What you post in a space shows up here, and you can pull it back any time.</p> : null}
      <ul className="m-0 list-none p-0">
        {shown.map((p) => {
          const news = p.newLikes + p.newComments > 0;
          const space = spaces.find((s) => s.id === p.spaceId);
          return (
            <li key={p.id} className="border-t border-dashed border-line first:border-t-0">
              <button type="button" aria-expanded={open === p.id} onClick={() => setOpen((o) => (o === p.id ? null : p.id))} className="flex min-h-14 w-full items-center gap-2.5 bg-transparent py-2 text-left text-ink">
                {news ? <span role="img" aria-label="New activity" className="size-2.5 flex-none rounded-full bg-rust" /> : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold leading-tight">{clip(gist(p), 80)}</span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted">{space?.title.split(',')[0] ?? 'A space'} · {p.ago} · {activityText(p).replace(/\. Tap when you’ve seen it\.$|\. Only you see likes\.$/, '')}</span>
                </span>
              </button>
              {open === p.id ? <div className="nm-pop pb-3"><Row p={p} space={space} order={sorted.map((x) => x.id)} /></div> : null}
            </li>
          );
        })}
      </ul>
      {posts.length > MOST ? (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-1 min-h-11 bg-transparent p-0 text-sm font-bold text-link">
          {all ? 'Show fewer' : `Show all ${posts.length}`}
        </button>
      ) : null}
    </HomeCard>
  );
}
