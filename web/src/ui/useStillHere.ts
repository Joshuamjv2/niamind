import { useEffect, useRef } from 'react';

/** For something slow that closes its sheet when done: is that sheet still up, or was it shut (and maybe reopened)? */
export function useStillHere() {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  return () => here.current;
}
