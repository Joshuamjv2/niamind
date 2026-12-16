import { IDLE_MS, lastPlace, rememberPlace } from './lastPlace';

describe('where you left off in your journal', () => {
  beforeEach(() => localStorage.clear());
  it('remembers the place, and forgets it after a long while away', () => {
    const t = Date.now();
    expect(lastPlace(t)).toBeNull();
    rememberPlace('album', t);
    expect(lastPlace(t + 60_000)).toBe('album');
    expect(lastPlace(t + IDLE_MS + 1)).toBeNull();
    expect(lastPlace(t)).toBeNull(); // and it is gone for good
  });
  it('ignores anything it does not understand', () => {
    localStorage.setItem('niamind.journal.place.me', '{"place":"attic","at":1}');
    expect(lastPlace()).toBeNull();
    localStorage.setItem('niamind.journal.place.me', 'not json');
    expect(lastPlace()).toBeNull();
  });
});
