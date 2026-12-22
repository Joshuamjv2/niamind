import { mediaApi } from '@/data/api/media';
import type { Media, MediaLimits } from '@/data/api/dto';
import { ApiError, isApiError } from '@/data/http/errors';
import { downscale } from './downscale';

type UploadStage = 'preparing' | 'uploading' | 'processing';
export type UploadProgress = { stage: UploadStage; percent: number };

/** Is this file worth sending at all? Returns a friendly reason if not. */
export function checkFile(file: File, limits: MediaLimits): string | null {
  const type = file.type || guessType(file.name);
  if (!limits.content_types.includes(type)) return 'Please use a JPEG, PNG, WebP or HEIC photo.';
  if (file.size > limits.max_bytes * 4) return 'That photo is very large. Try another one.'; // before shrinking; the real limit is checked after
  return null;
}

function guessType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  return ext === 'heic' ? 'image/heic' : ext === 'heif' ? 'image/heif' : '';
}

function put(
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); // fetch cannot report upload progress
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ApiError(xhr.status, 'upload_failed', 'The upload did not go through.'));
    xhr.onerror = () =>
      reject(new ApiError(0, 'network', "We couldn't reach Niamind. Please check your connection and try again."));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Send the bytes, trying again (twice) when the connection drops: mobile networks do that. */
async function putWithRetry(
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await put(url, headers, body, onProgress, signal);
    } catch (e) {
      const retryable = isApiError(e) && (e.status === 0 || e.status >= 500);
      if (!retryable || attempt >= 2) throw e;
      onProgress(0);
      await sleep(1000 * (attempt + 1));
    }
  }
}

/** Wait until the server has finished preparing the photo (usually a second or two). */
export async function waitUntilReady(
  id: string,
  signal?: AbortSignal,
  intervalMs = 800,
  timeoutMs = 60_000,
): Promise<Media> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const m = await mediaApi.get(id);
    if (m.status === 'ready') return m;
    if (m.status === 'failed')
      throw new ApiError(422, m.failure_code ?? 'processing_failed', 'We could not prepare that photo.');
    if (Date.now() > end)
      throw new ApiError(504, 'processing_timeout', 'That is taking longer than expected. Please try again.');
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    await sleep(intervalMs);
  }
}

/** The whole journey of one photo: shrink, ask for an upload address, send it straight to storage, wait for it to be ready. */
export async function uploadPhoto(
  file: File,
  opts: {
    alt?: string;
    limits: MediaLimits;
    onProgress?: (p: UploadProgress) => void;
    signal?: AbortSignal;
    pollMs?: number;
  },
): Promise<Media> {
  const say = (stage: UploadStage, percent: number) => opts.onProgress?.({ stage, percent });
  const problem = checkFile(file, opts.limits);
  if (problem) throw new ApiError(422, 'unsupported_type', problem);

  say('preparing', 0);
  const small = await downscale(file);
  const type = small.type || guessType(small.name) || 'image/jpeg';
  if (small.size > opts.limits.max_bytes) throw new ApiError(422, 'file_too_large', 'That photo is too big.');

  const ticket = await mediaApi.start({ content_type: type, size_bytes: small.size });
  say('uploading', 0);
  await putWithRetry(
    ticket.upload.url,
    ticket.upload.headers,
    small,
    (p) => say('uploading', Math.round(p * 100)),
    opts.signal,
  );

  say('processing', 100);
  await mediaApi.complete(ticket.id, opts.alt);
  return waitUntilReady(ticket.id, opts.signal, opts.pollMs);
}
