import { env } from '@/lib/env';
import type { Space } from '@/data/api';

/** The space's public page on the website: what people share on WhatsApp, Instagram or a poster. */
export const pageUrl = (id: string) => `${env.siteUrl}/spaces/${encodeURIComponent(id)}`;

/** The phone's own share sheet where there is one; otherwise copy the link. Says which happened. */
export async function sharePage(space: Pick<Space, 'id' | 'title'>): Promise<'shared' | 'copied' | 'cancelled'> {
  const url = pageUrl(space.id);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: `${space.title} on Niamind`, url });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  await navigator.clipboard.writeText(url);
  return 'copied';
}
