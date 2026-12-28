import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { errorCode, qk } from '@/data/api';
import { letterLinks, letterLinksKey, type LetterLink } from '@/data/api/letterLinks';
import { Button, useToast } from '@/ui';

/** Share it, email it once, or take it back. Shown once it's sealed, and again from your circle. */
export function SendLink({ link, onGone }: { link: LetterLink; onGone: () => void }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [email, setEmail] = useState('');
  const [emailed, setEmailed] = useState(link.emailed);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: letterLinksKey });

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ url: link.url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(link.url);
      say('Link copied.');
    } catch {
      say(link.url);
    }
  };
  const send = async () => {
    setBusy(true);
    try {
      await letterLinks.email(link.id, email.trim());
      setEmailed(true);
      say('On its way.');
      await refresh();
    } catch (e) {
      const code = errorCode(e);
      say(
        code === 'rate_limited'
          ? 'That’s enough emails for today. Share the link instead.'
          : code === 'validation_error'
            ? 'That doesn’t look like an email address.'
            : code === 'confirm_email'
              ? 'Confirm your email first.'
              : 'Could not send that. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  const takeBack = async () => {
    setBusy(true);
    try {
      await letterLinks.takeBack(link.id);
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: qk.stamps })]);
      say('Taken back. The link doesn’t work any more.');
      onGone();
    } catch {
      say('Could not take it back. Try again.');
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="nm-muted m-0 mb-4 text-center text-[15px] leading-snug">
        Anyone with the link can open it, so send it only to them. It lasts 30 days.
      </p>
      <Button className="w-full" onClick={() => void share()}>
        Share the link
      </Button>
      {emailed ? (
        <p className="m-0 mt-4 text-center font-bold">Emailed</p>
      ) : (
        <form
          className="mt-4 flex gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input
            type="email"
            required
            className="nm-field min-w-0 flex-1"
            aria-label={`${link.name}’s email`}
            placeholder={`${link.name}’s email`}
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" variant="secondary" className="flex-none px-4" disabled={busy || !email.trim()}>
            Email it
          </Button>
        </form>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => (sure ? void takeBack() : setSure(true))}
        className="mt-3 min-h-11 w-full bg-transparent text-[15px] font-bold text-rust-deep"
      >
        {sure ? 'Yes, take it back' : 'Take it back'}
      </button>
    </div>
  );
}
