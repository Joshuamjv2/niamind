import { env } from '@/lib/env';
import type { Space } from '@/data/api';

/** The space's public page on the website: what people share on WhatsApp, Instagram or a poster. */
const pageUrl = (id: string) => `${env.siteUrl}/spaces/${encodeURIComponent(id)}?invited=1`;

/** The phone's own share sheet where there is one; otherwise copy the link. Says which happened. */
export async function shareLink(title: string, url: string): Promise<'shared' | 'copied' | 'cancelled'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  await navigator.clipboard.writeText(url);
  return 'copied';
}

export const sharePage = (space: Pick<Space, 'id' | 'title'>) =>
  shareLink(`${space.title} on Niamind`, pageUrl(space.id));
