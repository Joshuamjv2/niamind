import {
  Handwriting,
  Paper,
  Postmark,
  RuledText,
  Signature,
  Stamp,
  WaxSeal,
  type LetterStyle,
  type PaperTint,
} from '@/paper';

/** An opened letter: the paper, who it's to, the words, the signature, and its writer's seal. */
export function TheLetter({
  to,
  from,
  postmark,
  seed,
  l,
  label = 'Letter',
}: {
  to: string;
  /** the writer: it's their seal */
  from: string | undefined;
  postmark: string;
  seed: string;
  l: { body: string; paper: PaperTint; style: LetterStyle; signature: string };
  label?: string;
}) {
  return (
    <Paper tint={l.paper} seed={seed} mode={l.style} folds label={label}>
      <div className="np-head">
        <p className="np-to">To {to},</p>
        <Postmark date={postmark} />
        <Stamp />
      </div>
      <RuledText className="px-[18px] pl-[54px]">
        {l.style === 'hand' ? <Handwriting text={l.body} seed={seed} /> : l.body}
      </RuledText>
      <div className="np-foot">
        <div>{l.signature ? <Signature path={l.signature} /> : null}</div>
        <WaxSeal seed={seed} letter={(from || 'N').slice(0, 1)} />
      </div>
    </Paper>
  );
}
