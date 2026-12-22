import type { DrawnAvatar } from './Avatar';

/** Niamind's own accounts say so beside their name. Nobody else can be called Niamind, or carry this. */
export function PersonName({ p }: { p: { name: string; avatar: DrawnAvatar } }) {
  return (
    <>
      {p.name}
      {p.avatar.ours ? <TeamMark /> : null}
    </>
  );
}

export function TeamMark() {
  return (
    <span className="ml-1.5 inline-block rounded-full border-[1.5px] border-[#1B2240] bg-[#F5C242] px-2 align-[1px] font-sans text-[12px] font-extrabold leading-normal tracking-normal text-[#1B2240]">
      <span className="sr-only">Niamind </span>Team
    </span>
  );
}
