/** Beside the name of something private. Says so aloud too. */
export function Lock({ size = 15, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Private"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block flex-none align-[-0.1em] ${className}`}
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
