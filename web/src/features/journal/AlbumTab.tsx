import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button, useToast } from '@/ui';
import { albumRepo, type Picture } from '@/data/device/db';
import { CloseIcon } from '@/app/shell/icons';
import { shrink } from './image';

const TINTS = ['#F5C242', '#CBEAE4', '#FBD8C4', '#E4DDF5', '#9AD7FF'];

function Thumb({ pic, tint }: { pic: Picture; tint: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(pic.blob);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [pic.blob]);
  return (
    <div className="relative aspect-square overflow-hidden rounded-xl border-[1.5px] border-ink shadow-[2px_2px_0_var(--color-shadow)]" style={{ background: tint }}>
      {src ? <img src={src} alt="A picture you kept" className="size-full object-cover" /> : null}
      <button type="button" aria-label="Remove picture" onClick={() => albumRepo.remove(pic.id)} className="absolute right-1 top-1 grid size-9 place-items-center rounded-full border-[1.5px] border-ink bg-paper">
        <CloseIcon size={14} />
      </button>
    </div>
  );
}

/** Your own pictures. They are shrunk and kept on this device only. */
export function AlbumTab() {
  const say = useToast((s) => s.say);
  const pics = useLiveQuery(() => albumRepo.list(), [], [] as Picture[]);
  const pick = useRef<HTMLInputElement>(null);
  const scan = useRef<HTMLInputElement>(null);

  const take = async (files: FileList | null, scanned: boolean) => {
    if (!files?.length) return;
    let kept = 0;
    for (const f of Array.from(files)) {
      try {
        const { blob, w, h } = await shrink(f);
        await albumRepo.add(blob, w, h);
        kept++;
      } catch {
        say('That picture could not be read here.');
      }
    }
    if (kept) say(scanned ? 'Kept in your album. Turning a page into words comes later.' : 'Kept in your album. Only on this device.');
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => pick.current?.click()}>Add a picture</Button>
        <Button variant="secondary" onClick={() => scan.current?.click()}>Scan a page</Button>
      </div>
      <input ref={pick} type="file" accept="image/*" multiple hidden aria-label="Choose pictures" onChange={(e) => { void take(e.target.files, false); e.target.value = ''; }} />
      <input ref={scan} type="file" accept="image/*" capture="environment" hidden aria-label="Take a picture of a page" onChange={(e) => { void take(e.target.files, true); e.target.value = ''; }} />
      {pics.length === 0 ? <p className="m-0 mt-5 text-muted">No pictures yet. Only you will ever see these.</p> : null}
      <div className="mt-5 grid grid-cols-3 gap-3">
        {pics.map((p, i) => <Thumb key={p.id} pic={p} tint={TINTS[i % TINTS.length]!} />)}
      </div>
    </div>
  );
}
