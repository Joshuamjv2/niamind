import { useState, type FormEvent } from 'react';
import { authApi } from '@/data/api/auth';
import { env } from '@/lib/env';
import { useAuth } from '@/features/auth/store';
import { describeError } from '@/features/auth/messages';
import { Button, Sheet, useToast } from '@/ui';

const BIO_MAX = 80;

/** "example.com/x" for show; the full address stays in the link. */
const shortLink = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

/** A few words and one link under someone's name. */
export function AboutLine({ bio, link }: { bio?: string; link?: string }) {
  if (!bio && !link) return null;
  return (
    <div className="mt-2.5">
      {bio ? <p className="m-0 text-[15px] leading-snug">{bio}</p> : null}
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="mt-0.5 inline-block max-w-full truncate text-[15px] font-bold text-ink underline decoration-mustard decoration-2 underline-offset-2"
        >
          {shortLink(link)}
        </a>
      ) : null}
    </div>
  );
}

/** Your own: the same line. Its Edit button sits with the profile's tabs and opens this sheet. */
export function MyAbout({ editing, onDone }: { editing: boolean; onDone: () => void }) {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const say = useToast((s) => s.say);
  const [bio, setBio] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  if (!user) return null;
  const p = user.profile;
  if (editing && !started) {
    // fill the boxes with what's there each time it opens
    setStarted(true);
    setBio(p.bio ?? '');
    setLink(p.link ?? '');
  }
  if (!editing && started) setStarted(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { bio: bio.trim(), link: link.trim() };
      const next = env.useMocks
        ? {
            ...user,
            profile: {
              ...p,
              ...body,
              link: body.link && !/^https?:\/\//i.test(body.link) ? `https://${body.link}` : body.link,
            },
          }
        : await authApi.updateProfile(body);
      setUser(next);
      onDone();
    } catch (err) {
      say(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <AboutLine bio={p.bio} link={p.link} />
      <Sheet open={editing} onClose={onDone} title="About you">
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm font-bold">
              A few words
              <input
                className="nm-field"
                maxLength={BIO_MAX}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Slow mornings, long walks"
              />
            </label>
            <span className="text-right text-xs font-semibold text-muted">
              {bio.length}/{BIO_MAX}
            </span>
          </div>
          <label className="flex flex-col gap-1 text-sm font-bold">
            A link
            <input
              className="nm-field"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={200}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="yoursite.com"
            />
          </label>
          <Button type="submit" className="mt-1.5" disabled={busy}>
            Save
          </Button>
        </form>
      </Sheet>
    </>
  );
}
