/** Dracara's half circle, sending out a call. The same drawing is app/icon.svg, for browser tabs. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" fill="#1d4fd8" />
      <path d="M10.8 23.4a5.2 5.2 0 0 1 10.4 0z" fill="#fff" />
      <g fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round">
        <path d="M7.2 23.4a8.8 8.8 0 0 1 17.6 0" />
        <path d="M4.6 17.6a12.6 12.6 0 0 1 22.8 0" opacity=".6" />
      </g>
    </svg>
  );
}
