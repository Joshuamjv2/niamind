import { useLayoutEffect, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk } from '@/data/api';
import { postmarkOf } from '@/data/api/postmark';
import { Avatar, Button, Chip, useToast, Hint } from '@/ui';
import {
  Handwriting,
  LETTER_STYLES,
  Paper,
  PAPER_TINTS,
  PAPER_TINT_KEYS,
  Postmark,
  RuledText,
  Signature,
  SignaturePad,
  Stamp,
  WaxSeal,
  type LetterStyle,
  type PaperTint,
} from '@/paper';
import { BackIcon } from '@/app/shell/icons';
import { StampRow } from './StampRow';
import { savedSignature, saveSignature } from './savedSignature';
import { offerAfterLetter } from '@/features/push/pushSteps';
import { useAuth } from '@/features/auth/store';

const MAX = 1500;

/** Write, look it over exactly as they will see it, then seal. Sealing spends a stamp and cannot be undone. */
export function LetterWriter() {
  const { to } = useSearch({ from: '/letters/new' });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const { data: stamps } = useQuery({ queryKey: qk.stamps, queryFn: api.stamps });
  const [recipient, setRecipient] = useState<string | undefined>(to);
  const [body, setBody] = useState('');
  const [paper, setPaper] = useState<PaperTint>('cream');
  const [style, setStyle] = useState<LetterStyle>('hand');
  const userId = useAuth((s) => s.user?.id);
  const [saved, setSaved] = useState(() => savedSignature(userId));
  const [signature, setSignature] = useState(saved);
  const [resigning, setResigning] = useState(!saved);
  const [remember, setRemember] = useState(true);
  const touched = useRef(false);
  // who you are can arrive a moment after this screen opens: pick the saved signature up then, unless you already signed
  useEffect(() => {
    const s = savedSignature(userId);
    if (!s || touched.current) return;
    setSaved(s);
    setSignature(s);
    setResigning(false);
  }, [userId]);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [previewing]); // the letter from its top, not from where you were writing

  const send = useMutation({
    mutationFn: () => api.sendLetter({ to: recipient!, body: body.trim(), paper, style, signature }),
    onSuccess: () => {
      if (resigning && remember && signature) saveSignature(userId, signature);
      void qc.invalidateQueries({ queryKey: qk.letters });
      void qc.invalidateQueries({ queryKey: qk.stamps });
      say('Sealed. It goes out with the next post.');
      void navigate({ to: '/circle' }).then(() => offerAfterLetter(userId, to_?.name ?? ''));
    },
    onError: (e) => {
      const code = errorCode(e);
      setError(
        code === 'no_stamps'
          ? 'You are out of stamps this week. New ones arrive on Monday.'
          : code === 'not_friends'
            ? 'Letters can only go to friends.'
            : code === 'validation_error'
              ? 'Something in this letter could not be sent. Go back, clear the signature and sign once more.'
              : code === 'network'
                ? 'You seem to be offline. Your letter is still here; try again when you are back.'
                : 'Could not send it. Try again in a moment.',
      );
    },
  });

  const friends = circle?.friends ?? [];
  const to_ = friends.find((f) => f.id === recipient);
  // only a known zero blocks sealing; if the count could not be loaded, let the server decide
  const outOfStamps = !!stamps && stamps.left < 1;
  const ready = !!to_ && body.trim().length > 0;

  const back = (
    <Link to="/circle" className="mt-3 inline-flex min-h-11 items-center gap-1 font-bold text-link">
      <BackIcon /> Circle
    </Link>
  );

  if (previewing && to_) {
    return (
      <main className="mx-auto min-h-dvh max-w-[480px] px-4 pb-16">
        <button
          type="button"
          onClick={() => setPreviewing(false)}
          className="mt-3 inline-flex min-h-11 items-center gap-1 bg-transparent p-0 font-bold text-link"
        >
          <BackIcon /> Back to your letter
        </button>
        <h1 className="mb-1 mt-1 font-display text-2xl font-bold tracking-tight">Before you seal it</h1>
        <p className="mb-4 mt-0 text-muted">
          This is how {to_.name} will see it when they open it. Once it is sealed, it cannot be changed.
        </p>
        <Paper tint={paper} seed="preview" mode={style} folds label="Letter preview">
          <div className="np-head">
            <p className="np-to">To {to_.name},</p>
            <Postmark date={postmarkOf(new Date())} />
            <Stamp />
          </div>
          <RuledText className="px-[18px] pl-[54px]">
            {style === 'hand' ? <Handwriting text={body.trim()} seed="preview" /> : body.trim()}
          </RuledText>
          <div className="np-foot">
            <div>{signature ? <Signature path={signature} /> : null}</div>
            <WaxSeal seed="preview" letter="N" />
          </div>
        </Paper>
        <p className="mb-0 mt-4 text-sm text-muted">
          It goes out with the next post (8 am or 5 pm their time), never instantly. This uses one stamp.
        </p>
        {outOfStamps ? (
          <p className="mb-0 mt-3 font-semibold text-rust">
            You are out of stamps this week. New ones arrive on Monday.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mb-0 mt-3 font-semibold text-rust">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-3">
          <Button
            className="flex-1"
            disabled={send.isPending || outOfStamps}
            onClick={() => {
              setError('');
              send.mutate();
            }}
          >
            {send.isPending ? 'Sealing…' : 'Seal and send'}
          </Button>
          <Button variant="quiet" onClick={() => setPreviewing(false)}>
            Keep writing
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pb-16">
      {back}
      <h1 className="mb-1 mt-1 font-display text-2xl font-bold tracking-tight">Write a letter</h1>
      <Hint id="letter-writer" className="mb-4 text-muted">
        Take your time. You will see it before it is sealed.
      </Hint>

      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-2 font-bold">To</legend>
        {friends.length === 0 ? (
          <p className="m-0 text-muted">
            Letters go to people in your circle. Ask someone you share a space with to be friends, and once they accept
            you can write.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {friends.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={recipient === f.id}
              onClick={() => setRecipient(f.id)}
              className={[
                'inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink py-1 pl-1 pr-3.5 font-bold',
                recipient === f.id ? 'bg-mustard' : 'bg-paper',
              ].join(' ')}
            >
              <Avatar a={f.avatar} size="sm" />
              {f.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 font-bold">Paper</legend>
        <div className="flex flex-wrap gap-2">
          {PAPER_TINT_KEYS.map((k) => (
            <Chip key={k} pressed={paper === k} onClick={() => setPaper(k)} className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-4 rounded-full border-[1.5px] border-ink"
                style={{ background: PAPER_TINTS[k] }}
              />
              {k}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 font-bold">Style</legend>
        <div className="flex flex-wrap gap-2">
          {LETTER_STYLES.map((s) => (
            <Chip key={s.key} pressed={style === s.key} onClick={() => setStyle(s.key)}>
              {s.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      <div className="mt-5">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, MAX))}
          aria-label="Your letter"
          placeholder="Dear…"
          rows={9}
          data-mode={style}
          className="np-write"
          style={{ '--tint': PAPER_TINTS[paper] } as CSSProperties}
        />
        <p className="mb-0 mt-1 text-right text-xs font-semibold text-muted">
          {body.length} / {MAX}
        </p>
      </div>

      <section className="mt-4">
        <h2 className="mb-2 text-base font-bold">Sign it</h2>
        {!resigning ? (
          <div className="rounded-2xl border-[1.5px] border-ink/20 bg-paper p-3">
            <Signature path={saved} />
            <p className="nm-muted mb-0 mt-1 text-sm">Signed with your saved signature.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  touched.current = true;
                  setResigning(true);
                  setSignature('');
                }}
              >
                Sign differently
              </Button>
              <Button
                variant="quiet"
                onClick={() => {
                  touched.current = true;
                  saveSignature(userId, '');
                  setSaved('');
                  setResigning(true);
                  setSignature('');
                }}
              >
                Forget it
              </Button>
            </div>
          </div>
        ) : (
          <>
            <SignaturePad
              onChange={(d) => {
                touched.current = true;
                setSignature(d);
              }}
            />
            <label className="mt-2 flex min-h-11 items-center gap-2.5 text-[15px]">
              <input
                type="checkbox"
                className="size-5 accent-[var(--color-teal)]"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              {saved ? 'Use this one from now on' : 'Remember my signature on this device'}
            </label>
          </>
        )}
      </section>

      <section className="mt-6 rounded-2xl border-[1.5px] border-ink bg-paper p-3.5">
        <h2 className="mb-2 mt-0 text-base font-bold">Your stamps</h2>
        <StampRow />
      </section>

      {outOfStamps ? (
        <p role="alert" className="mb-0 mt-3 font-semibold text-rust">
          You are out of stamps this week. New ones arrive on Monday.
        </p>
      ) : null}
      <Button className="mt-5 w-full" disabled={!ready} onClick={() => setPreviewing(true)}>
        See it before sealing
      </Button>
    </main>
  );
}
