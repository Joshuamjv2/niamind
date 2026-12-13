import { setupServer } from 'msw/node';

/** A fake Niamind API for tests. Each test adds the answers it needs with server.use(...). */
export const server = setupServer();
