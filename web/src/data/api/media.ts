import { api } from '../http/client';
import type { Media, MediaLimits, UploadTicket } from './dto';

export const mediaApi = {
  limits: () => api<MediaLimits>('/v1/media/limits'),
  start: (body: { content_type: string; size_bytes: number }) =>
    api<UploadTicket>('/v1/media/uploads', { method: 'POST', body: { kind: 'photo', ...body } }),
  complete: (id: string, alt_text?: string) =>
    api<Media>(`/v1/media/${id}/complete`, { method: 'POST', body: { alt_text: alt_text || null } }),
  get: (id: string) => api<Media>(`/v1/media/${id}`),
  /** What the photo shows, read aloud to people who can't see it. null clears it. */
  describe: (id: string, alt_text: string | null) =>
    api<Media>(`/v1/media/${id}`, { method: 'PATCH', body: { alt_text } }),
  remove: (id: string) => api<void>(`/v1/media/${id}`, { method: 'DELETE' }),
};
