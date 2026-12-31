import type { ReactNode } from 'react';
import type { Post } from '@/data/api';
import { wordsStyle } from '@/features/journal/look';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { Photo } from '@/features/media/Photo';
import type { PostPhoto } from '@/data/api';
import { Emojied } from '@/features/emoji/Emojied';
import { ReadMore, useShort } from './useShort';

/** A list with more than this shows its first few. */
const LIST_MOST = 7;
const LIST_START = 5;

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
  const short = useShort(!full);
  const items = post.list?.items ?? [];
  const cut = !full && items.length > LIST_MOST;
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
      {post.photos?.length ? <Photos photos={post.photos} onOpen={onPhoto} /> : null}
      {post.kind === 'list' && post.list ? (
        <div className="mt-3">
          <h3 className="m-0 font-display text-lg font-bold">
            <Emojied text={post.list.title} />
          </h3>
          <ul className="mb-0 mt-2 grid list-none gap-1.5 p-0">
            {(cut ? items.slice(0, LIST_START) : items).map((it) => (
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
          {cut ? <ReadMore id={post.id} onOpen={onOpen} /> : null}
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
 * A post's photos. One shows in its own shape (very tall ones are trimmed to 4:5);
 * two sit side by side; three put the first across the top; four make a square of squares.
 */
export function Photos({ photos, onOpen }: { photos: PostPhoto[]; onOpen?: (i: number) => void }) {
  const one = photos.length === 1;
  const p0 = photos[0]!;
  const tall = one && (p0.height ?? 1) / (p0.width ?? 1) > 1.25;
  return (
    <div className={['mt-3 grid gap-1.5 overflow-hidden rounded-2xl', one ? '' : 'grid-cols-2'].join(' ')}>
      {photos.map((m, i) => {
        const wide = photos.length === 3 && i === 0;
        const ratio = one ? (tall ? '4 / 5' : undefined) : wide ? '16 / 9' : photos.length === 2 ? '4 / 5' : '1 / 1';
        const pic = (
          <Photo
            media={m}
            frameless
            rounded="rounded-none"
            className={one ? 'w-full md:max-h-[440px]' : undefined}
            eager={i === 0}
            {...(ratio ? { ratio } : {})}
            sizes={one || wide ? '(min-width: 640px) 560px, 100vw' : '(min-width: 640px) 280px, 50vw'}
          />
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
