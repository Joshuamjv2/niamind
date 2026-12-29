import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk, type Space } from '@/data/api';
import { Button, useToast } from '@/ui';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';
import { RemovedBox } from './RemovedBox';
import { ShowMe } from './ShowMe';

/**
 * The way into a space you're not in: Join, or for a private one, ask and wait for a keeper.
 * Its house rules are shown above this, so the button agrees to them.
 */
export function WayIn({
  space: s,
  via,
  go,
  joined,
}: {
  space: Space;
  via?: 'page' | undefined;
  /** what joining also does, for the button: "go to the room" */
  go?: string | undefined;
  joined: () => void;
}) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const invite = useCreate((x) => x.invite);
  const [shown, setShown] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agree = !!s.rules?.length;
  const ask = !!s.private && !s.invited && !s.mine;
  const fresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['spaces'] }), qc.invalidateQueries({ queryKey: qk.space(s.id) })]);

  const run = async (fn: () => Promise<unknown>, done: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await fresh();
      done();
    } catch (e) {
      // it changed while this was open: show what it is now instead
      if (['removed', 'ask_first', 'not_private', 'ask_later'].includes(errorCode(e) ?? '')) await fresh();
      else setError(spaceError(e));
    } finally {
      setBusy(false);
    }
  };

  const youreIn = () => {
    joined();
    // still filling up: nothing to post yet, so say how many are missing instead
    const now = qc.getQueryData<Space>(qk.space(s.id));
    if (now?.gathering && now.needs)
      say(`You joined ${s.title}. ${now.needs} more ${now.needs === 1 ? 'person' : 'people'} and it opens.`, {
        label: 'Invite',
        run: () => invite(s.id),
      });
  };

  if (s.removed) return <RemovedBox slug={s.id} title={s.title} state={s.removed} />;
  if (ask && s.asked)
    return (
      <div className="flex items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-butter px-3.5 py-1.5">
        <p className="m-0 min-h-11 flex-1 content-center font-bold leading-snug">
          {s.asked === 'waiting' ? 'Asked. A keeper will answer.' : 'Not just now. You can ask again in a few days.'}
        </p>
        {s.asked === 'waiting' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => api.takeBackAsk(s.id),
                () => undefined,
              )
            }
            className="min-h-11 flex-none bg-transparent font-bold text-link"
          >
            Take it back
          </button>
        ) : null}
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {ask ? (
        <input
          className="nm-field"
          aria-label="Add a few words"
          placeholder="Add a few words (optional)"
          maxLength={200}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      ) : null}
      <ShowMe on={shown} onChange={setShown} />
      {error ? (
        <p role="alert" className="m-0 font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
      <Button
        className="w-full"
        disabled={busy}
        onClick={() =>
          void (ask
            ? run(
                () => api.askToJoin(s.id, { words: words.trim(), agreeRules: agree, via, shown }),
                () => say('Asked. We’ll tell you when you’re in.'),
              )
            : run(() => api.joinSpace(s.id, { agreeRules: agree, via, shown }), youreIn))
        }
      >
        {ask
          ? agree
            ? 'Agree and ask to join'
            : 'Ask to join'
          : go
            ? `Join and ${go}`
            : agree
              ? 'Agree and join'
              : 'Join'}
      </Button>
    </div>
  );
}
