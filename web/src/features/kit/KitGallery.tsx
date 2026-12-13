import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { PhotoPicker } from '@/features/media/PhotoPicker';
import { useAuth } from '@/features/auth/store';
import { Handwriting, Paper, Postmark, RuledText, Scrap, Signature, SignaturePad, Stamp, WaxSeal, PAPER_TINT_KEYS } from '@/paper';

const SAMPLE = 'Dear you,\n\nThis is how a letter looks. Every word is real text, so it can be read aloud, selected and zoomed.\n\nThinking of you.';

/** Developer page: every paper component, in one place. /kit */
export function KitGallery() {
  const [sig, setSig] = useState('');
  const signedIn = useAuth((s) => s.status === 'signedIn');
  return (
    <main className="mx-auto max-w-[480px] px-4 pb-24">
      <Link to="/" className="mt-3 inline-flex min-h-11 items-center font-bold text-link">Home</Link>
      <h1 className="mb-1 mt-1 font-display text-2xl font-bold">Paper kit</h1>
      <p className="mt-0 text-muted">Everything handwritten or paper-like, as reusable components.</p>

      {PAPER_TINT_KEYS.map((k, i) => (
        <section key={k} className="mt-8">
          <h2 className="mb-3 font-display text-lg font-bold">Paper: {k}</h2>
          <Paper tint={k} seed={'kit' + i} folds={i % 2 === 0} edge={i === 1 ? 'deckled' : 'inked'}>
            <div className="np-head"><Postmark date="3 Dec" /><Stamp /></div>
            <RuledText className="px-[18px] pl-[54px]"><Handwriting text={SAMPLE} seed={'kit' + i} /></RuledText>
            <div className="np-foot"><div><Signature path={sig} /></div><WaxSeal seed={'kit' + i} letter="N" /></div>
          </Paper>
        </section>
      ))}

      <section className="mt-8">
        <h2 className="mb-3 font-display text-lg font-bold">Bottle scrap</h2>
        <Scrap seed="bottle1"><RuledText bare><Handwriting text="If you are reading this, the sea did its job. I hope today is soft with you." seed="bottle1" /></RuledText></Scrap>
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-display text-lg font-bold">Photo upload</h2>
        {signedIn ? <PhotoPicker /> : <p className="m-0 text-muted"><Link to="/auth/login" search={{ next: '/kit' }} className="font-bold text-link">Sign in</Link> to try uploading a photo.</p>}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-display text-lg font-bold">Signature pad</h2>
        <SignaturePad onChange={setSig} />
      </section>
    </main>
  );
}
