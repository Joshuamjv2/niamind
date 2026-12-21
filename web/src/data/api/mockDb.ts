/**
 * The pretend server the app runs against offline and in tests. Split by area into ./mock/; this file puts
 * the parts together into one API with the same shape as the real one.
 */
import { circleMock } from './mock/circle';
import { postsMock } from './mock/posts';
import { roomsMock } from './mock/rooms';
import { spacesMock } from './mock/spaces';

export { mockTiming, resetMockDb } from './mock/state';

export const mockApi = { ...spacesMock, ...postsMock, ...roomsMock, ...circleMock };
