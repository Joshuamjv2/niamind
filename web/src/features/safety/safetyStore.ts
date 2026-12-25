import { create } from 'zustand';
import type { ReportKind } from '@/data/api';

/** Who it's about, so a report can offer "Block them too". */
export type About = { id: string; name: string };
export type ReportTarget = { kind: ReportKind; id: string; about: About };
/** A space's keeper taking someone out of it. */
export type RemoveTarget = { space: { id: string; title: string }; about: About };

/** The report and block sheets live in the app shell, so a post, comment, room, letter or card can open them. */
export const useSafety = create<{
  report: ReportTarget | null;
  block: About | null;
  remove: RemoveTarget | null;
  openReport: (t: ReportTarget) => void;
  openBlock: (p: About) => void;
  openRemove: (t: RemoveTarget) => void;
  close: () => void;
}>((set) => ({
  report: null,
  block: null,
  remove: null,
  openReport: (report) => set({ report, block: null, remove: null }),
  openBlock: (block) => set({ block, report: null, remove: null }),
  openRemove: (remove) => set({ remove, report: null, block: null }),
  close: () => set({ report: null, block: null, remove: null }),
}));

/** What the report sheet calls the thing. */
export const WHAT: Record<ReportKind, string> = {
  post: 'this post',
  comment: 'this comment',
  message: 'this message',
  letter: 'this letter',
  person: '',
  emoji: 'this emoji',
};
