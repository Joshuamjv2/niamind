import type { ReactNode } from 'react';
import type { Space } from '@/data/api';
import { Lock } from '@/ui';
import { HouseRules } from './HouseRules';
import { KnownHere } from './KnownHere';
import { SpaceBadge } from './SpaceBadge';
import { SpaceCover } from './SpaceCover';
import { SpacePhotos } from './SpacePhotos';
import { ToOpen } from './ToOpen';
import { WayIn } from './WayIn';

/** A space you're not in: what it is, its house rules, and the way in. `before` sits over the button; `go` ends its words. */
export function SpaceToJoin({
  space,
  via,
  go,
  before,
  joined,
}: {
  space: Space;
  via?: 'page' | undefined;
  go?: string | undefined;
  before?: ReactNode;
  joined: () => void;
}) {
  return (
    <section aria-labelledby="space-title" className="nm-pop mt-2 pb-8">
      {space.cover ? (
        <div className="mb-4 overflow-hidden rounded-[20px] border-[1.5px] border-ink">
          <SpaceCover cover={space.cover} title={space.title} />
        </div>
      ) : null}
      <div className="flex items-center gap-3">
        {space.cover ? null : <SpaceBadge space={space} size={48} />}
        <h1 id="space-title" className="m-0 font-display text-[34px] font-bold leading-none tracking-tight">
          {space.title}
        </h1>
        {space.private ? <Lock size={22} /> : null}
      </div>
      <p className="m-0 mt-2.5 whitespace-pre-line text-base leading-snug text-muted">{space.about}</p>
      <KnownHere space={space} full />
      <SpacePhotos photos={space.photos ?? []} title={space.title} className="mt-3" />
      {space.rules?.length ? (
        <div className="mt-4">
          <HouseRules rules={space.rules} title="House rules" />
        </div>
      ) : null}
      {space.gathering ? <ToOpen space={space} className="mt-5" /> : null}
      {before}
      <div className="mt-5">
        <WayIn space={space} via={via} go={go} joined={joined} />
      </div>
    </section>
  );
}
