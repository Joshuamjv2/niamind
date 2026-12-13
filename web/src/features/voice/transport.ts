import { voiceRepo, type VoiceRef } from '@/data/device/db';

/**
 * How a voice note leaves the recorder. Everything that records calls `voiceTransport.send` and gets back a
 * VoiceRef; everything that plays takes a VoiceRef. Today the sound stays on this device and only the reference
 * and the length go anywhere.
 *
 * Next step (backend): let /v1/media accept kind=audio (webm/ogg/m4a, short, re-encoded to Opus by the worker),
 * then add `uploadTransport` here: request an upload, PUT the blob, call complete, and return { ref: 'media:<id>' }.
 * Switch `voiceTransport` to it and nothing else in the app changes.
 */
export type VoiceTransport = { name: 'device' | 'upload'; send: (blob: Blob, secs: number) => Promise<VoiceRef> };

export const deviceTransport: VoiceTransport = {
  name: 'device',
  send: async (blob, secs) => ({ ref: `device:${await voiceRepo.add(blob, secs)}`, secs }),
};

export const voiceTransport: VoiceTransport = deviceTransport;

/** The local id of a voice note kept on this device, or null when it lives somewhere else. */
export const localVoiceId = (v: VoiceRef): string | null => (v.ref.startsWith('device:') ? v.ref.slice('device:'.length) : null);
