const p = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.4,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;
export const PenIcon = () => (
  <svg {...p}>
    <path d="M4 20l1.2-4.6L16.8 3.8a2 2 0 0 1 2.8 2.8L8 18.2 4 20z" />
    <path d="M14.5 6l3.5 3.5" />
  </svg>
);
export const HomeIcon = () => (
  <svg {...p}>
    <path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />
  </svg>
);
export const GlobeIcon = () => (
  <svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  </svg>
);
export const CircleIcon = () => (
  <svg {...p}>
    <circle cx="9" cy="9" r="3.2" />
    <circle cx="17" cy="10" r="2.6" />
    <path d="M3 20c.5-3.5 3-5.5 6-5.5s5.5 2 6 5.5M16 14.8c2.6 0 4.6 1.7 5 4.7" />
  </svg>
);
export const BackIcon = () => (
  <svg {...p}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg {...p} fill={filled ? '#F5C242' : 'none'}>
    <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8z" />
  </svg>
);
export const HeartIcon = ({ filled }: { filled: boolean }) => (
  <svg {...p} fill={filled ? '#C2410C' : 'none'}>
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.4A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
  </svg>
);
export const BookmarkIcon = ({ filled }: { filled: boolean }) => (
  <svg {...p} fill={filled ? '#F5C242' : 'none'}>
    <path d="M6 4h12v16l-6-4-6 4z" />
  </svg>
);
export const ChevronDown = () => (
  <svg {...p} width={16} height={16}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);
export const SearchIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...p} width={size} height={size}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </svg>
);
export const CheckIcon = () => (
  <svg {...p} width={18} height={18}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const UserIcon = () => (
  <svg {...p}>
    <circle cx="12" cy="8.5" r="3.6" />
    <path d="M4.5 20c.6-4 3.8-6 7.5-6s6.9 2 7.5 6" />
  </svg>
);
export const BellIcon = ({ filled = false }: { filled?: boolean }) => (
  <svg {...p} width={20} height={20} strokeWidth={2.2} fill={filled ? '#F5C242' : 'none'}>
    <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7.5 2 7.5H4S6 15 6 9z" />
    <path d="M10 20a2 2 0 0 0 4 0" />
  </svg>
);
export const CloseIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...p} width={size} height={size} strokeWidth={2.6}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const SparkIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M12 2l2.2 6.3L21 10l-6.8 1.7L12 18l-2.2-6.3L3 10l6.8-1.7z"
      fill="#F5C242"
      stroke="#1B2240"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);
export const PlayIcon = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8 5l12 7-12 7z" fill="#fff" />
  </svg>
);
export const PauseIcon = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
    <rect x="6" y="5" width="4.5" height="14" rx="1" fill="#fff" />
    <rect x="13.5" y="5" width="4.5" height="14" rx="1" fill="#fff" />
  </svg>
);
export const CommentIcon = () => (
  <svg {...p}>
    <path d="M4 5h16v11H9l-5 4z" />
  </svg>
);
export const PlusIcon = ({ size = 26 }: { size?: number }) => (
  <svg {...p} width={size} height={size} strokeWidth={2.8}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const BreatheIcon = () => (
  <svg {...p}>
    <circle cx="12" cy="12" r="3.2" />
    <circle cx="12" cy="12" r="8" strokeDasharray="2.5 3" />
  </svg>
);
export const ShareIcon = ({ size = 22 }: { size?: number }) => (
  <svg {...p} width={size} height={size}>
    <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" />
    <path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
  </svg>
);
export const LinkIcon = () => (
  <svg {...p} width={20} height={20}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);
export const SaveIcon = () => (
  <svg {...p} width={20} height={20}>
    <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" />
    <path d="M5 19h14" />
  </svg>
);
export const StopIcon = () => (
  <svg {...p} width={20} height={20}>
    <circle cx="12" cy="12" r="8" />
    <path d="M6.5 17.5l11-11" />
  </svg>
);
export const PinIcon = ({ size = 16 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M15.5 2.5l6 6-2.8 1.2-3.9 3.9.8 5.1-1.9 1.9-4.1-4.1-5.4 5.4-1.3-1.3 5.4-5.4-4.1-4.1 1.9-1.9 5.1.8 3.9-3.9z" />
  </svg>
);
