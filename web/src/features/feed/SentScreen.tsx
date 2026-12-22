import { useEffect, useState } from 'react';
import { Link, useParams, useRouter } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type SentPost } from '@/data/api';
import { Avatar, PersonName, QuickMenu } from '@/ui';
import { PhotoViewer, viewerSource } from '@/ui/PhotoViewer';
import { BackIcon } from '@/app/shell/icons';
import { useSafety } from '@/features/safety/safetyStore';
import { CommentThread } from './CommentThread';
import { PostBody } from './PostBody';
import { PostCard } from './PostCard';
import { SEND_LINES } from './sendLines';

const pill =
  'inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink no-underline';

/** A post a friend sent you. In its space already: the post as you'd see it there. If not: what it says, no names. */
export function SentScreen() {
  const { id } = useParams({ from: '/_app/sent/$id' });
  const router = useRouter();
  const qc = useQueryClient();
  const { data: sent, isPending, isError } = useQuery({ queryKey: qk.sentPost(id), queryFn: () => api.sentPost(id) });
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const here = sent?.inside ? spaces.find((s) => s.id === sent.post.spaceId) : undefined;
  const there = !!sent;
  useEffect(() => {
    if (there) void api.markSentOpened(id).then(() => qc.invalidateQueries({ queryKey: qk.sentToMe }));
  }, [there, id, qc]);
  const back = () => (window.history.length > 1 ? router.history.back() : void router.navigate({ to: '/' }));

  return (
    <div className="pb-8">
      <button
        type="button"
        onClick={back}
        aria-label="Back"
        className="-ml-2 grid size-11 place-items-center rounded-full bg-transparent"
      >
        <BackIcon />
      </button>
      {isPending ? (
        <p className="nm-muted mt-2" role="status">
          Opening the post…
        </p>
      ) : null}
      {isError ? <p className="mt-2 font-bold">We could not open that just now. Try again.</p> : null}
      {sent === null ? <p className="mt-2 font-bold">This post isn’t here any more.</p> : null}
      {sent ? (
        <>
          <header className="mt-1 flex items-center gap-3">
            <Avatar a={sent.sender.avatar} />
            <div className="min-w-0 flex-1">
              <h1 className="m-0 font-display text-[22px] font-bold leading-tight tracking-tight">
                From <PersonName p={sent.sender} />
              </h1>
              {sent.line ? <p className="m-0 text-[15px] text-muted">{SEND_LINES[sent.line]}</p> : null}
            </div>
            <Link to="/letters/new" search={{ to: sent.sender.id }} className={pill}>
              Write
            </Link>
          </header>
          {sent.inside ? (
            <>
              <PostCard
                key={sent.post.id}
                post={sent.post}
                author={sent.post.author}
                {...(here ? { space: here } : {})}
                full
              />
              <CommentThread
                postId={sent.post.id}
                postAuthorId={sent.post.authorId}
                commentsOff={!!sent.post.commentsOff}
                keptSpace={here?.canEdit ? { id: here.id, title: here.title } : null}
              />
            </>
          ) : (
            <Outside sent={sent} />
          )}
        </>
      ) : null}
    </div>
  );
}

function Outside({ sent }: { sent: SentPost }) {
  const { post, spaceTitle } = sent;
  const [photo, setPhoto] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const { openReport } = useSafety();
  return (
    <>
      <article className="mt-3 rounded-[20px] border border-line bg-paper px-4 pb-4 pt-3">
        <header className="flex items-center gap-3">
          <p className="m-0 min-w-0 flex-1 font-bold">
            {post.author.name}
            <span className="block text-sm font-normal text-muted">{post.ago}</span>
          </p>
          <button
            type="button"
            aria-label="More for this post"
            title="More"
            aria-haspopup="dialog"
            onClick={() => setMenu(true)}
            className="-mr-2 grid size-11 flex-none place-items-center rounded-full bg-transparent text-muted"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="5" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="12" cy="19" r="2" />
            </svg>
          </button>
        </header>
        <PostBody post={post} full onPhoto={setPhoto} />
        {post.photos?.length ? (
          <PhotoViewer
            photos={post.photos.map((m, i) => ({
              key: m.id,
              ...viewerSource(m.variants),
              alt: m.alt_text || `Photo ${i + 1} of ${post.photos!.length}`,
            }))}
            index={photo}
            onIndex={setPhoto}
          />
        ) : null}
      </article>
      <Link to="/space/$slug" params={{ slug: post.spaceId }} className={`${pill} mt-3`}>
        See {spaceTitle}
      </Link>
      <QuickMenu
        open={menu}
        onClose={() => setMenu(false)}
        title="This post"
        actions={[
          {
            label: 'Report this post',
            onSelect: () => openReport({ kind: 'post', id: post.id, about: { id: post.authorId, name: 'The writer' } }),
          },
        ]}
      />
    </>
  );
}
