/**
 * Opening a journal from when it was locked with a code before it left the phone. Only used to bring one into the
 * account: nothing is locked this way any more.
 *
 * The journal had its own random key, and that key was locked with the journal code (and, if they liked, a second
 * time with their password).
 */
type Bytes = Uint8Array<ArrayBuffer>;
export type OldSpare = { salt: string; rounds: number; wrapped: string };
export type OldLock = OldSpare & { sealed_code: string; spare: OldSpare | null };

const enc = new TextEncoder();
const dec = new TextDecoder();

export function fromB64(s: string): Bytes {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Throws if the key is wrong or a single byte has changed. */
export async function unseal(key: Bytes, data: Bytes, about: string): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
  const how = { name: 'AES-GCM', iv: data.slice(0, 12), additionalData: enc.encode(about) };
  return new Uint8Array(await crypto.subtle.decrypt(how, k, data.slice(12)));
}

/** Capitals, dashes, commas and extra spaces don't matter when someone types their code. */
const tidyCode = (code: string) =>
  code
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s,.;:_\-–—]+/g, ' ')
    .trim();

async function unwrap(lock: OldSpare, secret: string, about: string): Promise<Bytes | null> {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(lock.salt), iterations: lock.rounds };
  const k = new Uint8Array(await crypto.subtle.deriveBits(how, base, 256));
  try {
    return await unseal(k, fromB64(lock.wrapped), about);
  } catch {
    return null;
  }
}

/** The journal's key, from the code or their password, or null when it's neither. */
export async function openOld(lock: OldLock, secret: string): Promise<Bytes | null> {
  return (
    (await unwrap(lock, tidyCode(secret), 'key')) ?? (lock.spare ? await unwrap(lock.spare, secret, 'spare') : null)
  );
}

/** What was inside a locked item: some JSON, and maybe a recording or picture after it. */
export type Inside = { t: string; row: Record<string, unknown>; blob?: { field: string; type: string } };
export function unpack(b: Bytes): { inside: Inside; blob: Bytes } {
  const n = new DataView(b.buffer, b.byteOffset).getUint32(0);
  return { inside: JSON.parse(dec.decode(b.subarray(4, 4 + n))) as Inside, blob: b.slice(4 + n) };
}
