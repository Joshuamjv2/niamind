import { voiceRepo, type VoiceRef } from '@/data/device/db';
import { localVoiceId } from './transport';

/** Forget a voice note you decided not to keep, if it lives on this device. */
export async function dropVoice(v: VoiceRef) {
  const id = localVoiceId(v);
  if (id) await voiceRepo.remove(id);
}
