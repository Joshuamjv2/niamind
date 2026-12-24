import type { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { env } from '@/lib/env';
import { ensureToken } from './http/client';
import { qk } from './api';

/**
 * The app's live connection. The server sends small nudges ("room X changed", "your circle changed");
 * the app then refetches through the normal API. While it's connected, screens stop asking the server
 * every few seconds. If it can't connect (some office or hotel networks block it), nothing breaks:
 * the screens just keep asking, as before.
 */
export const useLive = create<{ on: boolean }>(() => ({ on: false }));

/** How often a screen asks the server: rarely while live (a safety net), often when not. */
export const every = (live: boolean, offlineMs: number, liveMs: number | false = 60_000) => (live ? liveMs : offlineMs);

type Nudge =
  | { t: 'ready' | 'ping' }
  | { t: 'rooms'; ids?: string[]; spaces?: string[] | null }
  | { t: 'room'; id: string }
  | { t: 'me'; what: 'room' | 'circle' | 'posts' | 'letters' | 'album' }
  | { t: 'feed'; space?: string | null }
  | { t: 'post'; id: string };

const BACKOFF = [1_000, 2_000, 5_000, 10_000, 30_000];

let socket: WebSocket | null = null;
let qc: QueryClient | null = null;
let tries = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let stopped = true;
let watching: string | null = null;
const pending = new Set<string>(); // query keys to refresh, gathered for a moment so a burst is one fetch
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function refresh(...keys: (readonly unknown[])[]) {
  for (const k of keys) pending.add(JSON.stringify(k));
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    const all = [...pending].map((k) => JSON.parse(k) as unknown[]);
    pending.clear();
    for (const queryKey of all) void qc?.invalidateQueries({ queryKey });
  }, 150);
}

/**
 * What everyone hears at once (a room opened somewhere, a new post) is fetched a moment later, at a different
 * moment for each person, so the server isn't asked by everybody in the same instant.
 */
const soon = new Map<string, ReturnType<typeof setTimeout>>();
function refreshSoon(key: readonly unknown[], within = 3_000) {
  const k = JSON.stringify(key);
  if (soon.has(k)) return;
  soon.set(
    k,
    setTimeout(
      () => {
        soon.delete(k);
        void qc?.invalidateQueries({ queryKey: key });
      },
      500 + Math.random() * (within - 500),
    ),
  );
}
/** A post in a space you're not in changes nothing for you. */
const inSpace = (slug?: string | null) => {
  const mine = qc?.getQueryData<{ id: string }[]>(qk.spaces);
  return !slug || !mine || mine.some((s) => s.id === slug);
};

/** Is it about a room in your list, or in one of your spaces? */
function listed({ ids, spaces }: { ids?: string[]; spaces?: string[] | null }) {
  if (!spaces) return true;
  const rooms = qc?.getQueryData<{ id: string }[]>(qk.rooms) ?? [];
  return rooms.some((r) => ids?.includes(r.id)) || spaces.some((s) => s === 'open' || inSpace(s));
}

/** Fetched in the last few seconds, or being fetched right now. */
const fresh = (queryKey: readonly unknown[]) =>
  (qc?.getQueryCache().findAll({ queryKey }) ?? []).every(
    (q) => q.state.fetchStatus === 'fetching' || Date.now() - q.state.dataUpdatedAt < 3_000,
  );

function handle(n: Nudge) {
  switch (n.t) {
    case 'ready':
      tries = 0;
      useLive.setState({ on: true });
      if (watching) socket?.send(JSON.stringify({ t: 'watch', post: watching }));
      // things may have changed while we were away; what was fetched a moment ago (opening the app) is still good
      refresh(['room']);
      refresh(
        ...[qk.rooms, qk.currentRoom, qk.circle, qk.myPosts, ['feed'], qk.letters, ['album', 'me']].filter(
          (k) => !fresh(k),
        ),
      );
      break;
    case 'rooms':
      if (listed(n)) refreshSoon(qk.rooms, 6_000);
      break;
    case 'room':
      refresh(qk.room(n.id));
      break;
    case 'me':
      if (n.what === 'room') refresh(qk.currentRoom, qk.rooms);
      if (n.what === 'circle') refresh(qk.circle);
      if (n.what === 'posts') refresh(qk.myPosts);
      if (n.what === 'letters') refresh(qk.letters, qk.stamps);
      if (n.what === 'album') refresh(['album', 'me']);
      break;
    case 'feed':
      if (inSpace(n.space)) refreshSoon(['feed']);
      break;
    case 'post':
      refresh(qk.comments(n.id), qk.post(n.id));
      break;
  }
}

async function connect() {
  if (stopped || socket) return;
  const token = await ensureToken();
  if (!token || stopped || socket) return;
  const url = `${env.apiUrl.replace(/^http/, 'ws')}/v1/live`;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    return later();
  }
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token }));
  ws.onmessage = (e) => {
    try {
      handle(JSON.parse(String(e.data)) as Nudge);
    } catch {
      /* not one of ours */
    }
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    useLive.setState({ on: false });
    later();
  };
  ws.onerror = () => ws.close();
}

function later() {
  if (stopped) return;
  clearTimeout(timer);
  timer = setTimeout(() => void connect(), BACKOFF[Math.min(tries++, BACKOFF.length - 1)]);
}

function wake() {
  // back on the screen or back online: try now instead of waiting out the backoff
  if (document.visibilityState === 'visible' && !socket && !stopped) {
    tries = 0;
    clearTimeout(timer);
    void connect();
  }
}

export function startLive(client: QueryClient) {
  if (!stopped || typeof WebSocket === 'undefined') return;
  qc = client;
  stopped = false;
  tries = 0;
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  void connect();
}

export function stopLive() {
  stopped = true;
  clearTimeout(timer);
  document.removeEventListener('visibilitychange', wake);
  window.removeEventListener('online', wake);
  socket?.close();
  socket = null;
  useLive.setState({ on: false });
}

/** Follow one post's comments while they are on screen (null: stop). */
export function watchPost(id: string | null) {
  watching = id;
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: 'watch', post: id }));
}
