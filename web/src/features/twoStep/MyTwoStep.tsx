import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { twoStepApi, twoStepKey, type TwoStepStart } from '@/data/api/twoStep';
import { Button, Sheet, useToast } from '@/ui';
import { BackupCodes } from './BackupCodes';
import { CodeForm } from './CodeForm';
import { SetUp } from './SetUp';

/** Yours, once it's on: how many backup codes are left, new ones, and moving to a new phone. */
export function MyTwoStep() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data } = useQuery({ queryKey: twoStepKey, queryFn: twoStepApi.status });
  const [sheet, setSheet] = useState<null | 'codes' | 'move'>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [first, setFirst] = useState<TwoStepStart | null>(null);
  if (!data?.on) return null;
  const close = () => {
    setSheet(null);
    setCodes(null);
    setFirst(null);
    void qc.invalidateQueries({ queryKey: twoStepKey });
  };
  return (
    <section aria-labelledby="my-two-step" className="mt-3 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <h2 id="my-two-step" className="nm-heading">
        Your two-step sign-in
      </h2>
      <p
        className={['m-0 mt-1 text-[15px]', data.codes_left < 3 ? 'font-bold text-rust-deep' : 'text-muted'].join(' ')}
      >
        {data.codes_left === 1 ? '1 backup code left' : `${data.codes_left} backup codes left`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Button variant="secondary" onClick={() => setSheet('codes')}>
          New backup codes
        </Button>
        <Button variant="secondary" onClick={() => setSheet('move')}>
          Move to a new phone
        </Button>
      </div>
      <Sheet open={sheet === 'codes'} onClose={close} title="New backup codes">
        {codes ? (
          <BackupCodes codes={codes} onDone={close} />
        ) : (
          <>
            <p className="m-0 mb-4 text-muted">The old ones stop working.</p>
            <CodeForm button="Make new ones" onCode={async (code) => setCodes(await twoStepApi.newCodes(code))} />
          </>
        )}
      </Sheet>
      <Sheet open={sheet === 'move'} onClose={close} title="Move to a new phone">
        {first ? (
          <SetUp
            first={first}
            moving
            onDone={() => {
              close();
              say('Done. Your codes come from this phone now.');
            }}
          />
        ) : (
          <CodeForm button="Next" backup onCode={async (code) => setFirst(await twoStepApi.start(code))} />
        )}
      </Sheet>
    </section>
  );
}
