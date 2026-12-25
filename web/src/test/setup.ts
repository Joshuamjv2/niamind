import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './server';
import { closeChannel } from '@/data/http/crossTab';
import { resetRefreshState } from '@/data/http/refresh';
import { resetAuthStore } from '@/features/auth/store';
import { mockTiming, resetMockDb } from '@/data/api/mockDb';
import { usePostSheets } from '@/features/feed/postSheets';
import { useRoomUi } from '@/features/rooms/roomStore';
import { useUi } from '@/lib/ui-store';
import { resetWhose } from '@/data/device/whose';
import { emptyBook } from '@/data/journal/book';
import { resetMockJournal } from '@/data/api/journal';
import { resetMockEmojis } from '@/data/api/emojis';

// Under a full parallel run the default 1s wait is too tight; real failures still fail, just a little later.
configure({ asyncUtilTimeout: 3000 });

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(async () => {
  cleanup();
  await resetWhose();
  server.resetHandlers();
  resetRefreshState();
  resetAuthStore();
  closeChannel();
  sessionStorage.clear();
  // where you left off in your journal: each test starts fresh
  for (const k of Object.keys(localStorage))
    if (k.startsWith('niamind.journal.place') || k.startsWith('niamind.home.folds')) localStorage.removeItem(k);
  resetMockDb();
  emptyBook();
  resetMockJournal();
  resetMockEmojis();
  Object.assign(mockTiming, { replyMs: 4000, chatterMs: 9000, closeMs: 60_000 });
  useRoomUi.setState({ joinId: null, openRoomSpace: undefined, composeSpace: undefined, composeDraft: null, seen: {} });
  useUi.setState({ notebookOpen: false, notebookRoom: null });
  usePostSheets.getState().close();
});
afterAll(async () => {
  // the last test may end while something is still on its way (a post being sent): let it land before the page goes
  await new Promise((r) => setTimeout(r, 400));
  server.close();
});

// jsdom has no layout; native <dialog> methods are missing too
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute('open');
};
