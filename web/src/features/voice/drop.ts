import { voiceRepo, type VoiceRef } from '@/data/journal/book';
import { localVoiceId } from './transport';

/** Forget a voice note you decided not to keep, if it's in your journal. */
export async function dropVoice(v: VoiceRef) {
  const id = localVoiceId(v);
  if (id) await voiceRepo.remove(id);
}
