import { isApiError } from '@/data/http/errors';
import { describeError } from '@/features/auth/messages';
import { Button } from './Button';

/** Something didn't arrive: say so plainly, and a way to ask again. */
export function DidNotLoad({
  error,
  again,
  className = 'mt-4',
}: {
  error: unknown;
  again: () => unknown;
  className?: string;
}) {
  // the server not understanding us isn't something they can fix by looking again
  const say = isApiError(error) && error.code !== 'validation_error' ? describeError(error) : 'That didn’t load.';
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${className}`}>
      <p className="m-0 font-bold">{say}</p>
      <Button variant="secondary" className="!min-h-11 text-[15px]" onClick={() => void again()}>
        Try again
      </Button>
    </div>
  );
}
