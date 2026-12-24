import { useEffect, useState } from 'react';

/**
 * The height you can actually see. On older iPhones (an iPhone 8, say) the browser's toolbar covers the bottom of
 * the page, and "the bottom of the screen" in CSS sits under it, so a sheet pinned there was cut off. The visual
 * viewport is what's really on screen; the sheet is pinned to the bottom of that and never taller than it.
 * When the keyboard opens, iPhones also slide that visible part down the page (`offsetTop`): the sheet has to go
 * with it, or it ends up above the top of the screen.
 */
export function useVisible(on: boolean) {
  const [seen, setSeen] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const update = () => {
      const now = { height: Math.round(vv.height), top: Math.max(0, Math.round(vv.offsetTop)) };
      setSeen((was) => (was?.height === now.height && was.top === now.top ? was : now));
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [on]);
  return seen;
}
