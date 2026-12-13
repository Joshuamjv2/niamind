import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mediaApi } from '@/data/api/media';
import type { Media } from '@/data/api/dto';
import { describeError } from '@/features/auth/messages';
import { uploadPhoto, type UploadProgress } from './upload';

export type UploadState =
  | { status: 'idle' }
  | { status: 'working'; progress: UploadProgress }
  | { status: 'done'; media: Media }
  | { status: 'error'; message: string };

/** One photo upload with progress. Call `start(file, alt)`; cancel with `cancel()`. */
export function useUploadPhoto() {
  const limits = useQuery({ queryKey: ['media', 'limits'], queryFn: mediaApi.limits, staleTime: 10 * 60_000, retry: 1 });
  const [state, setState] = useState<UploadState>({ status: 'idle' });
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => () => ctl.current?.abort(), []);

  const start = useCallback(
    async (file: File, alt?: string) => {
      if (!limits.data) {
        setState({ status: 'error', message: 'One moment, we are getting ready. Please try again.' });
        return null;
      }
      ctl.current?.abort();
      const c = (ctl.current = new AbortController());
      setState({ status: 'working', progress: { stage: 'preparing', percent: 0 } });
      try {
        const media = await uploadPhoto(file, { alt, limits: limits.data, signal: c.signal, onProgress: (progress) => setState({ status: 'working', progress }) });
        setState({ status: 'done', media });
        return media;
      } catch (e) {
        if (c.signal.aborted) setState({ status: 'idle' });
        else setState({ status: 'error', message: describeError(e) });
        return null;
      }
    },
    [limits.data],
  );

  const cancel = useCallback(() => ctl.current?.abort(), []);
  const reset = useCallback(() => setState({ status: 'idle' }), []);
  return { state, start, cancel, reset, limits: limits.data };
}
