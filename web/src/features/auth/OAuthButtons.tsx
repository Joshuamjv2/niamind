import { useQuery } from '@tanstack/react-query';
import { authApi } from '@/data/api/auth';
import { OrDivider } from './AuthLayout';

/** "Continue with Google / Apple", shown only for the providers the server has set up. Plain links: the browser leaves for the provider. */
export function OAuthButtons({ returnTo, verb = 'Continue' }: { returnTo?: string; verb?: string }) {
  const { data } = useQuery({
    queryKey: ['oauth-providers'],
    queryFn: authApi.providers,
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!data?.length) return null;
  return (
    <div className="mt-6">
      <div className="grid gap-3">
        {data.map((p) => (
          <a
            key={p.id}
            href={authApi.oauthStartUrl(p.id, returnTo)}
            className="inline-flex min-h-12 items-center justify-center rounded-full border-[1.5px] border-ink bg-paper px-5 text-[15px] font-bold text-ink no-underline shadow-[2px_2px_0_var(--color-shadow)]"
          >
            {verb} with {p.name}
          </a>
        ))}
      </div>
      <OrDivider />
    </div>
  );
}
