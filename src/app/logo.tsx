/**
 * The Issue Radar mark ("Ping"): a new issue (dot in a ring) sending out a signal.
 * The ring and waves follow the text color, so it works in light and dark mode.
 * Keep the shapes in sync with src/app/icon.svg (the browser-tab icon).
 */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="5 5 54 54" width={size} height={size} aria-hidden="true" className={className}>
      <circle cx="32" cy="32" r="12" fill="none" stroke="currentColor" strokeWidth="5" />
      <circle cx="32" cy="32" r="5" className="fill-emerald-600 dark:fill-emerald-500" />
      <path
        d="M49.09 16.61 A23 23 0 0 1 49.09 47.39 M14.91 47.39 A23 23 0 0 1 14.91 16.61"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}
