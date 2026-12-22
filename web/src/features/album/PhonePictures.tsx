import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Picture } from '@/data/device/db';
import { dropPicture, phonePictures } from '@/data/journal/moving';
import { useAuth } from '@/features/auth/store';
import { albumApi } from '@/data/api/album';
import { mediaApi } from '@/data/api/media';
import { uploadPhoto } from '@/features/media/upload';
import { describeError } from '@/features/auth/messages';
import { useToast } from '@/ui';
import { dayOf } from './dates';

/**
 * Pictures from before the album went on your profile: they were kept only on this phone. Nothing leaves the phone
 * until you tap the button, and then they go in as "just me", so nobody sees them until you share one.
 */
export function PhonePictures() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const user = useAuth((s) => s.user?.id);
  const [pics, setPics] = useState<Picture[]>([]);
  useEffect(() => {
    let here = true;
    if (user)
      void phonePictures(user)
        .catch(() => [])
        .then((p) => here && setPics(p));
    return () => {
      here = false;
    };
  }, [user]);
  const limits = useQuery({
    queryKey: ['media', 'limits'],
    queryFn: mediaApi.limits,
    staleTime: 10 * 60_000,
    retry: 1,
  });
  const [done, setDone] = useState<number | null>(null);
  if (!pics.length) return null;

  const move = async () => {
    if (!limits.data) return say('One moment, we are getting ready. Please try again.');
    let moved = 0;
    setDone(0);
    for (const p of pics) {
      try {
        const file = new File([p.blob], `picture-${p.id}.jpg`, { type: p.blob.type || 'image/jpeg' });
        const media = await uploadPhoto(file, { limits: limits.data });
        await albumApi.add(media.id, { private: true, takenOn: dayOf(p.date) });
        await dropPicture(user!, p.id); // safely in the album now
        moved++;
        setDone(moved);
      } catch (e) {
        say(`Stopped after ${moved}: ${describeError(e)}`);
        break;
      }
    }
    setDone(null);
    setPics(await phonePictures(user!));
    void qc.invalidateQueries({ queryKey: ['album', 'me'] });
    if (moved) say(moved === 1 ? 'In your album, just for you.' : `${moved} pictures in your album, just for you.`);
  };

  return (
    <section
      aria-label="Pictures still only on this phone"
      className="mt-4 rounded-3xl border-[1.5px] border-ink bg-mint p-4"
    >
      <p className="m-0 font-bold">
        {pics.length === 1
          ? '1 picture is still only on this phone.'
          : `${pics.length} pictures are still only on this phone.`}
      </p>
      <button
        type="button"
        disabled={done !== null}
        onClick={() => void move()}
        className="mt-3 inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-5 text-[15px] font-bold text-ink disabled:opacity-70"
      >
        {done !== null
          ? `Putting them in… ${done} of ${pics.length}`
          : pics.length === 1
            ? 'Put it in my album'
            : 'Put them in my album'}
      </button>
    </section>
  );
}
