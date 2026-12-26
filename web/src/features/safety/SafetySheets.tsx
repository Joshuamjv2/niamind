import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type ReportReason } from '@/data/api';
import { Button, Sheet, useToast } from '@/ui';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { spaceError } from '@/features/spaces/messages';
import { useSafety, WHAT, type About, type RemoveTarget, type ReportTarget } from './safetyStore';

const REASONS: { k: ReportReason; label: string }[] = [
  { k: 'unkind', label: 'Unkind or bullying' },
  { k: 'sexual', label: 'Sexual or unwanted' },
  { k: 'spam', label: 'Spam or selling' },
  { k: 'danger', label: 'Someone may be in danger' },
  { k: 'underage', label: 'Seems under 18' },
  { k: 'other', label: 'Something else' },
];

const NOTE_MAX = 500;

/** Everything that shows other people's things, refreshed once something is hidden. */
function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => !['me', 'auth'].includes(String(q.queryKey[0])) });
}

/** Report and Block, opened from anywhere (see safetyStore). */
export function SafetySheets() {
  const { report, block, remove, close } = useSafety();
  return (
    <>
      <Sheet
        open={!!report}
        onClose={close}
        title={
          report ? (report.kind === 'person' ? `Report ${report.about.name}` : `Report ${WHAT[report.kind]}`) : 'Report'
        }
      >
        {report ? <ReportForm key={`${report.kind}:${report.id}`} target={report} /> : null}
      </Sheet>
      <Sheet open={!!block} onClose={close} title={block ? `Block ${block.name}?` : 'Block'}>
        {block ? <BlockConfirm who={block} /> : null}
      </Sheet>
      <Sheet
        open={!!remove}
        onClose={close}
        title={remove ? `Remove ${remove.about.name} from ${remove.space.title}?` : 'Remove'}
      >
        {remove ? <RemoveConfirm key={`${remove.space.id}:${remove.about.id}`} target={remove} /> : null}
      </Sheet>
    </>
  );
}

function ReportForm({ target }: { target: ReportTarget }) {
  const say = useToast((s) => s.say);
  const { close, openBlock } = useSafety();
  const closeCard = usePersonSheet((s) => s.close);
  const refresh = useRefreshAll();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const name = target.about.name;
  const why = reason === 'other'; // none of the others fits: only their words can say it
  const left = NOTE_MAX - note.length;

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await api.report(target.kind, target.id, reason, note);
      close();
      if (target.kind === 'person') closeCard();
      await refresh();
      say('Thank you. The Niamind team will look at it.');
    } catch {
      say('Could not send that. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="nm-muted m-0 mb-1 text-sm">
        {name} won’t know who reported it. Only the Niamind team can see that.
        {target.kind !== 'person' ? ' It’s hidden for you straight away.' : ''}
      </p>
      <div role="radiogroup" aria-label="Why">
        {REASONS.filter((r) => target.kind !== 'emoji' || r.k !== 'underage').map((r) => (
          <button
            key={r.k}
            type="button"
            role="radio"
            aria-checked={reason === r.k}
            onClick={() => setReason(r.k)}
            className="flex min-h-12 w-full items-center gap-3 border-b border-dashed border-line bg-transparent px-1 text-left text-[15px] font-bold text-ink"
          >
            <span
              aria-hidden="true"
              className={[
                'size-5 flex-none rounded-full border-[1.5px] border-ink',
                reason === r.k ? 'border-[6px] border-teal' : '',
              ].join(' ')}
            />
            {r.label}
          </button>
        ))}
      </div>
      {reason === 'danger' ? (
        <p className="m-0 mt-2.5 rounded-2xl border-[1.5px] border-ink bg-peach px-3 py-2.5 text-sm font-semibold">
          If someone is in danger right now, call{' '}
          <a href="tel:999" className="font-bold text-ink">
            999
          </a>{' '}
          or{' '}
          <a href="tel:112" className="font-bold text-ink">
            112
          </a>
          .
        </p>
      ) : null}
      <textarea
        className="nm-field mt-4"
        rows={2}
        maxLength={NOTE_MAX}
        aria-label={why ? 'What’s wrong?' : 'Add a short description (optional)'}
        placeholder={why ? 'What’s wrong?' : 'Add a short description (optional)'}
        aria-required={why}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {left <= 80 ? (
        <p role="status" className="m-0 mt-1 text-right text-[13px] font-semibold text-muted">
          {left} left
        </p>
      ) : null}
      <Button
        className="mt-4 w-full"
        disabled={!reason || busy || (why && note.trim().length < 3)}
        onClick={() => void send()}
      >
        {busy ? 'Sending…' : 'Send report'}
      </Button>
      {target.about.id !== 'me' && target.about.id !== 'someone' ? (
        <button
          type="button"
          onClick={() => openBlock(target.about)}
          className="mt-1.5 min-h-11 w-full bg-transparent text-[15px] font-bold text-ink"
        >
          Block {name} too
        </button>
      ) : null}
    </div>
  );
}

function BlockConfirm({ who }: { who: About }) {
  const say = useToast((s) => s.say);
  const close = useSafety((s) => s.close);
  const closeCard = usePersonSheet((s) => s.close);
  const refresh = useRefreshAll();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api.blockPerson(who.id);
      close();
      closeCard();
      await refresh();
      say(`${who.name} is blocked.`);
    } catch {
      say('Could not block just now. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <p className="m-0 text-[15px] leading-relaxed">
        You won’t see each other’s posts, comments, letters or rooms. {who.name} won’t be told. You can unblock in
        Settings.
      </p>
      <div className="mt-4 flex gap-2.5">
        <Button variant="secondary" className="flex-1" onClick={close}>
          Cancel
        </Button>
        <Button className="flex-1 !bg-rust-deep" disabled={busy} onClick={() => void go()}>
          Block
        </Button>
      </div>
    </div>
  );
}

/** A keeper taking someone out of their space. The person is told, never by whom; the reason is for the team. */
function RemoveConfirm({ target }: { target: RemoveTarget }) {
  const say = useToast((s) => s.say);
  const close = useSafety((s) => s.close);
  const closeCard = usePersonSheet((s) => s.close);
  const refresh = useRefreshAll();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const who = target.about.name;
  const go = async () => {
    setBusy(true);
    try {
      await api.removeFromSpace(target.space.id, target.about.id, note);
      close();
      closeCard();
      await refresh();
      say(`${who} is out of ${target.space.title}.`);
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <p className="m-0 text-[15px] leading-relaxed">
        {who} will be told they were removed, not by whom, and can ask to come back. Their posts there go out of sight.
      </p>
      <textarea
        className="nm-field mt-3"
        rows={2}
        maxLength={300}
        aria-label="Why, just for the keepers (optional)"
        placeholder="Why, just for the keepers (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="mt-4 flex gap-2.5">
        <Button variant="secondary" className="flex-1" onClick={close}>
          Cancel
        </Button>
        <Button className="flex-1 !bg-rust-deep" disabled={busy} onClick={() => void go()}>
          Remove
        </Button>
      </div>
    </div>
  );
}
