import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { Post } from '@/data/api';
import { wordsStyle } from '@/features/journal/look';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { Photo } from '@/features/media/Photo';
import type { PostPhoto } from '@/data/api';
import { Emojied } from '@/features/emoji/Emojied';
import { ReadMore, useShort, useShortList } from './useShort';

/** Among other posts, the most photos one shows. The last says how many more there are. */
const PHOTOS_MOST = 4;

/** What a post says or shows, without its header and buttons. */
export function PostBody({
  post,
  full,
  onPhoto,
  onOpen,
}: {
  post: Post;
  full?: boolean;
  onPhoto?: (i: number) => void;
  /** just before "Read more" goes to the post */
  onOpen?: () => void;
}) {
  // among other posts a long one shows its start; on its own page it's all there
  // (fewer lines when they're big, or when there are photos to fit in as well)
  const short = useShort(!full, post.photos?.length ? 3 : post.words?.size === 'big' ? 4 : 6);
  const list = useShortList(!full);
  const text = (
    <span ref={short.ref} className={short.className}>
      <Emojied text={post.text} />
    </span>
  );
  const more = short.long ? <ReadMore id={post.id} onOpen={onOpen} /> : null;
  return (
    <>
      {post.kind === 'words' && post.words ? <Words post={post}>{text}</Words> : null}
      {/* words posted without a style (the server allows it): plain text */}
      {post.kind === 'words' && !post.words && post.text ? (
        <p className="mb-0 mt-3 whitespace-pre-wrap text-[17px] [overflow-wrap:anywhere]">{text}</p>
      ) : null}
      {post.kind === 'words' ? more : null}
      {post.kind === 'voice' && post.voice ? (
        <div className="mt-3">
          <VoicePlayer voice={post.voice} />
          {post.text ? <p className="mb-0 mt-2 [overflow-wrap:anywhere]">{text}</p> : null}
          {more}
        </div>
      ) : null}
      {post.kind === 'photo' && post.text ? (
        <p className="mb-0 mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
      ) : null}
      {post.kind === 'photo' ? more : null}
      {post.photos?.length ? (
        <Photos photos={post.photos} onOpen={onPhoto} {...(full ? {} : { rest: { id: post.id, onOpen } })} />
      ) : null}
      {post.kind === 'list' && post.list ? (
        <div className="mt-3">
          <h3 className="m-0 font-display text-lg font-bold">
            <Emojied text={post.list.title} />
          </h3>
          <ul
            ref={list.ref}
            className="mb-0 mt-2 grid list-none gap-1.5 overflow-hidden p-0"
            style={{ maxHeight: list.height }}
          >
            {post.list.items.map((it) => (
              <li key={it} className="flex gap-2">
                <span aria-hidden="true" className="text-rust">
                  •
                </span>
                <span className="min-w-0">
                  <Emojied text={it} />
                </span>
              </li>
            ))}
          </ul>
          {list.height ? <ReadMore id={post.id} onOpen={onOpen} /> : null}
        </div>
      ) : null}
    </>
  );
}

/** Styled words, the same way as "Style the words" in the composer and the notebook. */
function Words({ post, children }: { post: Post; children: ReactNode }) {
  const w = post.words!;
  const s = wordsStyle({ font: w.font, size: w.size ?? 'small', align: w.align ?? 'left', bg: w.bg });
  if (w.bg === 'none') {
    // plain words: just the text, in the writing the person picked
    const fz = w.font === 'plain' && (w.size ?? 'small') === 'small' ? 17 : s.fz;
    return (
      <p
        className="mb-0 mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]"
        style={{ fontFamily: s.fam, fontWeight: s.fw, fontSize: fz, textAlign: s.align, lineHeight: 1.5 }}
      >
        {children}
      </p>
    );
  }
  return (
    <p
      className={[
        'mb-0 mt-3 whitespace-pre-wrap rounded-2xl [overflow-wrap:anywhere]',
        s.paper ? 'nm-on-lines border border-line' : 'nm-postcolour',
      ].join(' ')}
      style={{
        background: s.bg,
        color: w.fg ?? s.fg,
        fontFamily: s.fam,
        fontWeight: s.fw,
        fontSize: s.fz,
        textAlign: s.align,
        lineHeight: s.lh,
        padding: s.pad,
      }}
    >
      {children}
    </p>
  );
}

/**
 * A post's photos. One shows in its own shape (very tall ones are trimmed to 4:5); two sit side by side;
 * an odd number puts the first across the top. Wide screens get flatter shapes, so they never fill the window.
 * With `rest`, only the first four show, and the last leads to the others on the post's page.
 */
export function Photos({
  photos,
  onOpen,
  rest,
}: {
  photos: PostPhoto[];
  onOpen?: (i: number) => void;
  rest?: { id: string; onOpen?: () => void };
}) {
  const shown = rest ? photos.slice(0, PHOTOS_MOST) : photos;
  const more = photos.length - shown.length;
  const one = shown.length === 1;
  const p0 = shown[0]!;
  const tall = one && (p0.height ?? 1) / (p0.width ?? 1) > 1.25;
  return (
    <div className={['mt-3 grid gap-1.5 overflow-hidden rounded-2xl', one ? '' : 'grid-cols-2'].join(' ')}>
      {shown.map((m, i) => {
        const wide = !one && shown.length % 2 === 1 && i === 0;
        const pair = shown.length === 2;
        const ratio = one ? (tall ? '4 / 5' : undefined) : wide ? '16 / 9' : pair ? '4 / 5' : '1 / 1';
        const flatter = one
          ? 'md:max-h-[440px]'
          : wide
            ? 'md:aspect-[21/9]!'
            : pair
              ? 'md:aspect-square!'
              : 'md:aspect-[3/2]!';
        const pic = (
          <Photo
            media={m}
            frameless
            rounded="rounded-none"
            className={`w-full ${flatter}`}
            eager={i === 0}
            {...(ratio ? { ratio } : {})}
            sizes={one || wide ? '(min-width: 640px) 560px, 100vw' : '(min-width: 640px) 280px, 50vw'}
          />
        );
        if (rest && more && i === shown.length - 1)
          return (
            <Link
              key={m.id}
              to="/posts/$id"
              params={{ id: rest.id }}
              onClick={rest.onOpen}
              aria-label={`See all ${photos.length} photos`}
              className="relative block no-underline"
            >
              {pic}
              <span className="absolute inset-0 grid place-items-center bg-ink/55 text-3xl font-bold text-white">
                +{more}
              </span>
            </Link>
          );
        return onOpen ? (
          <button
            key={m.id}
            type="button"
            onClick={() => onOpen(i)}
            aria-label={photos.length > 1 ? `Open photo ${i + 1} of ${photos.length}` : 'Open the photo'}
            className={['block w-full bg-transparent p-0', wide ? 'col-span-2' : ''].join(' ')}
          >
            {pic}
          </button>
        ) : (
          <div key={m.id} className={wide ? 'col-span-2' : undefined}>
            {pic}
          </div>
        );
      })}
    </div>
  );
}
