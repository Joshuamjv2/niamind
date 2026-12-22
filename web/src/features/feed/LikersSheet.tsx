import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Avatar, Sheet } from '@/ui';
import { usePostSheets } from './postSheets';
import { snippetOf } from './snippet';

/** Who liked one of your posts. Only you ever see this. */
export function LikersSheet() {
  const { likers: postId, close } = usePostSheets();
  const { data: mine = [] } = useQuery({ queryKey: qk.myPosts, queryFn: api.myPosts, enabled: !!postId });
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle, enabled: !!postId });
  const post = mine.find((p) => p.id === postId);
  const n = post?.likers.length ?? 0;
  const friends = new Set(circle?.friends.map((f) => f.id));
  return (
    <Sheet open={!!post} onClose={close} title={n === 1 ? 'Liked by 1 person' : `Liked by ${n} people`}>
      {post ? <p className="nm-muted m-0 truncate text-sm">{snippetOf(post, 70)}</p> : null}
      <p className="nm-muted mb-1 mt-1.5 text-sm leading-snug">Only you can see who liked your posts.</p>
      {post?.likers.map((p) => (
        <div key={p.id} className="nm-line flex items-center gap-3 py-2.5">
          <Avatar a={p.avatar} label={p.id === 'me' ? 'You' : p.name} size={44} />
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold">{p.id === 'me' ? 'You' : p.name}</span>
            {p.id === 'me' ? null : (
              <span className="nm-muted block text-[13px]">
                {friends.has(p.id) ? 'In your circle' : 'In the space'}
              </span>
            )}
          </span>
        </div>
      ))}
    </Sheet>
  );
}
