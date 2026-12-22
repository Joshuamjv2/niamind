import { Button, useToast } from '@/ui';

/** Ten codes, shown this once. */
export function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const say = useToast((s) => s.say);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      say('Copied.');
    } catch {
      say('That did not work. Write them down instead.');
    }
  };
  const save = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([`Niamind backup codes\nEach works once, after your password.\n\n${codes.join('\n')}\n`], {
        type: 'text/plain',
      }),
    );
    link.download = 'niamind-backup-codes.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  return (
    <div>
      <p className="m-0 text-[16px] leading-snug text-muted">
        No phone? Use one of these instead of the 6 digits, after your password.
      </p>
      <ul
        aria-label="Backup codes"
        className="m-0 mt-4 grid list-none grid-cols-2 gap-y-2.5 rounded-2xl border-[1.5px] border-ink bg-butter px-2.5 py-3.5 text-center font-mono text-[16.5px] font-bold"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={() => void copy()}>
          Copy
        </Button>
        <Button variant="secondary" onClick={save}>
          Download
        </Button>
      </div>
      <Button className="mt-3 w-full" onClick={onDone}>
        I’ve saved them
      </Button>
    </div>
  );
}
