import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { authApi } from '@/data/api/auth';
import type { ApiUser } from '@/data/api/dto';
import { resetAuthStore, useAuth } from './store';
import { useTimeZone } from './useTimeZone';

const someone = (timezone?: string) => ({ id: 'a', timezone }) as ApiUser;
const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

afterEach(() => {
  vi.restoreAllMocks();
  resetAuthStore();
});

it('tells the server where you are, once', async () => {
  const save = vi.spyOn(authApi, 'updateProfile').mockResolvedValue(someone(here));
  useAuth.setState({ user: someone('Pacific/Chatham') });
  renderHook(() => useTimeZone());
  await waitFor(() => expect(useAuth.getState().user?.timezone).toBe(here));
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith({ timezone: here });
});

it('says nothing when it already knows, or when an older server doesn’t ask', () => {
  const save = vi.spyOn(authApi, 'updateProfile').mockResolvedValue(someone(here));
  for (const tz of [here, undefined]) {
    useAuth.setState({ user: someone(tz) });
    renderHook(() => useTimeZone()).unmount();
  }
  expect(save).not.toHaveBeenCalled();
});
