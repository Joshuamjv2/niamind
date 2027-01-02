import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { errorCode } from '@/data/api';
import { ApiError } from '@/data/http/errors';
import { env } from '@/lib/env';

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** It usually takes a second or two, before they've finished typing. Past this, something is blocking it. */
const PATIENCE = 20_000;
let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('turnstile failed to load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

const blocked = () => new ApiError(0, 'bot_check_blocked', 'The check could not run.');
type Waiter = { ok: (token: string) => void; no: (e: Error) => void };

/**
 * The quiet "are you a person" check from Cloudflare, for making an account. It runs while they type, and nearly
 * everyone never sees it. `run` waits for its answer, so nobody can be too quick, and asks again by itself if an
 * answer was used up or too old. `box` goes above the button: empty, unless Cloudflare wants a tap.
 * With no site key (development) it does nothing at all.
 */
export function useBotCheck(): {
  box: ReactNode;
  asking: boolean;
  run: <T>(send: (token?: string) => Promise<T>) => Promise<T>;
} {
  const on = !!env.turnstileSiteKey;
  const el = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const waiter = useRef<Waiter | null>(null);
  const [asking, setAsking] = useState(false);
  const askingNow = useRef(false);
  const ask = (yes: boolean) => {
    askingNow.current = yes;
    setAsking(yes);
  };

  const start = useCallback(async () => {
    await loadScript();
    if (!el.current || !window.turnstile || id.current) return;
    id.current = window.turnstile.render(el.current, {
      sitekey: env.turnstileSiteKey,
      appearance: 'interaction-only',
      size: el.current.clientWidth < 300 ? 'compact' : 'flexible',
      theme: 'light',
      callback: (t: string) => {
        ask(false);
        token.current = t;
        waiter.current?.ok(t);
      },
      'expired-callback': () => (token.current = null), // it gets a fresh one by itself
      'error-callback': () => {
        token.current = null; // it tries again by itself
        return true;
      },
      'unsupported-callback': () => waiter.current?.no(blocked()),
      'before-interactive-callback': () => ask(true),
      'after-interactive-callback': () => ask(false),
    });
  }, []);

  useEffect(() => {
    if (!on) return;
    start().catch(() => undefined); // tried again when they press the button
    return () => {
      if (id.current) window.turnstile?.remove(id.current);
      id.current = null;
      waiter.current?.no(blocked());
    };
  }, [on, start]);

  useEffect(() => {
    if (asking && waiter.current) el.current?.scrollIntoView?.({ block: 'center' });
  }, [asking]);

  const answer = useCallback(async (): Promise<string> => {
    if (token.current) return token.current;
    if (!id.current)
      await start().catch(() => {
        throw blocked();
      });
    if (token.current) return token.current;
    return new Promise<string>((resolve, reject) => {
      const since = { at: Date.now() };
      const tick = setInterval(() => {
        if (askingNow.current)
          since.at = Date.now(); // it's their turn: no hurry
        else if (Date.now() - since.at > PATIENCE) waiter.current?.no(blocked());
      }, 500);
      const end = () => {
        clearInterval(tick);
        waiter.current = null;
      };
      waiter.current = { ok: (t) => (end(), resolve(t)), no: (e) => (end(), reject(e)) };
    });
  }, [start]);

  const run = useCallback(
    async <T,>(send: (token?: string) => Promise<T>): Promise<T> => {
      if (!on) return send();
      const once = async () => {
        const t = await answer();
        try {
          return await send(t);
        } catch (e) {
          // an answer works once: the next try needs a new one, and it can start on that now
          token.current = null;
          if (id.current) window.turnstile?.reset(id.current);
          throw e;
        }
      };
      try {
        return await once();
      } catch (e) {
        if (errorCode(e) !== 'bot_check_failed') throw e;
        return once();
      }
    },
    [on, answer],
  );

  const box = on ? (
    <div className={asking ? 'mt-4' : ''}>
      {asking ? <p className="m-0 mb-2 font-bold">One last thing: tick this box to show you’re a person.</p> : null}
      <div ref={el} />
    </div>
  ) : null;
  return { box, asking, run };
}
