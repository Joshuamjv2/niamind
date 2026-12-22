import { voiceRepo, type VoiceRef } from '@/data/journal/book';
import { api } from '@/data/api';

/**
 * How a voice note leaves the recorder. Everything that records calls a transport's `send` and gets back a
 * VoiceRef; everything that plays takes a VoiceRef.
 * - journal: goes into your journal, which is only ever yours.
 * - upload: goes to the server, converted so every phone can play it. For posts, which others hear.
 */
export type VoiceTransport = { name: 'journal' | 'upload'; send: (blob: Blob, secs: number) => Promise<VoiceRef> };

export const journalTransport: VoiceTransport = {
  name: 'journal',
  send: async (blob, secs) => ({ ref: `device:${await voiceRepo.add(blob, secs)}`, secs }),
};

export const uploadTransport: VoiceTransport = {
  name: 'upload',
  send: (blob, secs) => api.uploadVoice(blob, secs),
};

/** The default: only yours. Anything other people will hear passes `uploadTransport`. */
export const voiceTransport: VoiceTransport = journalTransport;

/** The id of a voice note in your journal, or null when it lives somewhere else. */
export const localVoiceId = (v: VoiceRef): string | null =>
  v.ref.startsWith('device:') ? v.ref.slice('device:'.length) : null;
