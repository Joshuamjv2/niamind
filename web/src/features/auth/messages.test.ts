import { ApiError } from '@/data/http/errors';
import { describeError, fieldErrors, messageForCode } from './messages';

describe('messages', () => {
  it('has friendly words for known codes', () => {
    expect(messageForCode('invalid_credentials')).toMatch(/did not match/);
    expect(messageForCode('oauth_denied')).toMatch(/cancelled/);
  });
  it('falls back to the server message, then to a generic one', () => {
    expect(messageForCode('brand_new_code', 'Server words.')).toBe('Server words.');
    expect(messageForCode('brand_new_code')).toMatch(/went wrong/);
  });
  it('turns a rate limit into a wait time', () => {
    expect(describeError(new ApiError(429, 'rate_limited', 'x', { retry_after: 30 }))).toMatch(/a minute/);
    expect(describeError(new ApiError(429, 'rate_limited', 'x', { retry_after: 600 }))).toMatch(/10 minutes/);
  });
  it('handles errors that did not come from the API', () => {
    expect(describeError(new Error('boom'))).toMatch(/went wrong/);
  });
  it('reads per-field messages of a 422', () => {
    const e = new ApiError(422, 'validation_error', 'x', {
      fields: [
        { field: 'handle', message: 'Taken.' },
        { field: 'password', message: 'Short.' },
      ],
    });
    expect(fieldErrors(e)).toEqual({ handle: 'Taken.', password: 'Short.' });
    expect(fieldErrors(new Error('x'))).toEqual({});
  });
});
