import { WORDS } from './words';

/**
 * The lock on the copy of a journal. Everything here happens on the person's own device.
 *
 * - The journal has its own random key. Every page, note and recording is locked with it before it leaves.
 * - That key is locked with the journal code (five words, or their own), stretched so guessing is slow.
 * - The server gets the locked key and the locked items. Never the code, never the key.
 */

export type Lock = { salt: string; rounds: number; wrapped: string; sealed_code: string };

const ROUNDS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();
type Bytes = Uint8Array<ArrayBuffer>;

export function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s: string): Bytes {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
const aes = (raw: Bytes) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Lock some bytes. `about` ties them to where they belong, so one item can't be passed off as another. */
export async function seal(key: Bytes, data: Bytes, about: string): Promise<Bytes> {
  const iv = random(12);
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, await aes(key), data));
  const all = new Uint8Array(12 + out.length);
  all.set(iv);
  all.set(out, 12);
  return all;
}
/** Throws if the key is wrong or a single byte has changed. */
export async function unseal(key: Bytes, data: Bytes, about: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData: enc.encode(about) }, await aes(key), data.slice(12)));
}

/** Capitals, dashes, commas and extra spaces don't matter when someone types their code. */
export const tidyCode = (code: string) =>
  code.normalize('NFKC').toLowerCase().replace(/[\s,.;:_\-–—]+/g, ' ').trim();

export const MIN_CODE = 12;

/** Five words picked at random. */
export function newCode(): string {
  const words: string[] = [];
  const top = Math.floor(65536 / WORDS.length) * WORDS.length; // so every word is equally likely
  while (words.length < 5) {
    const n = crypto.getRandomValues(new Uint16Array(1))[0]!;
    if (n < top) words.push(WORDS[n % WORDS.length]!);
  }
  return words.join(' ');
}

async function codeKey(code: string, salt: Bytes, rounds: number): Promise<Bytes> {
  const base = await crypto.subtle.importKey('raw', enc.encode(tidyCode(code)), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, 256));
}

export const newKey = () => random(32);

/** Lock the journal's key with a code: when starting, and again whenever the code changes. */
export async function lockKey(key: Bytes, code: string): Promise<Lock> {
  const salt = random(16);
  return {
    salt: toB64(salt),
    rounds: ROUNDS,
    wrapped: toB64(await seal(await codeKey(code, salt, ROUNDS), key, 'key')),
    sealed_code: toB64(await seal(key, enc.encode(tidyCode(code)), 'code')),
  };
}
/** The journal's key, or null when the code is wrong. */
export async function openKey(lock: Lock, code: string): Promise<Bytes | null> {
  const k = await codeKey(code, fromB64(lock.salt), lock.rounds);
  try {
    return await unseal(k, fromB64(lock.wrapped), 'key');
  } catch {
    return null;
  }
}
/** The code as it is now, for a device that has the journal open. */
export const readCode = async (key: Bytes, lock: Lock) => dec.decode(await unseal(key, fromB64(lock.sealed_code), 'code'));

/** What's inside a locked item: some JSON, and maybe a recording or picture after it. */
export type Inside = { t: string; row: Record<string, unknown>; blob?: { field: string; type: string } };

export function pack(inside: Inside, blob?: Bytes): Bytes {
  const head = enc.encode(JSON.stringify(inside));
  const out = new Uint8Array(4 + head.length + (blob?.length ?? 0));
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  if (blob) out.set(blob, 4 + head.length);
  return out;
}
export function unpack(b: Bytes): { inside: Inside; blob: Bytes } {
  const n = new DataView(b.buffer, b.byteOffset).getUint32(0);
  return { inside: JSON.parse(dec.decode(b.subarray(4, 4 + n))) as Inside, blob: b.slice(4 + n) };
}
