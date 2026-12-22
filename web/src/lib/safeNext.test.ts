import { safeNext } from './safeNext';

describe('safeNext', () => {
  it('keeps paths inside the app', () => {
    expect(safeNext('/letters/new?to=a')).toBe('/letters/new?to=a');
    expect(safeNext('/')).toBe('/');
  });
  it.each([
    '//evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/\\evil.com',
    '/a\nb',
    undefined,
    42,
    '/auth/login',
    '',
  ])('refuses %s', (v) => {
    expect(safeNext(v)).toBe('/');
  });
  it('refuses very long values and uses the fallback', () => {
    expect(safeNext('/' + 'a'.repeat(300), '/home')).toBe('/home');
  });
});
