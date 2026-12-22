import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';

/** Is there anything new under the bell? Checked when the app comes back into view, and once a minute. */
export function useUpdatesDot() {
  const { data } = useQuery({ queryKey: qk.updatesNew, queryFn: api.updatesNew, refetchInterval: 60_000 });
  return !!data;
}
