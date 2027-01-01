/** A C-shaped space with someone inside it. The same drawing is in public/icon.svg. */
export function Logo({ size = 24, word = true }: { size?: number; word?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden={word} role="img" aria-label="CollabSpace">
        <rect width="24" height="24" rx="6" fill="var(--accent)" />
        <path
          d="M18.5 7.2V7a2 2 0 0 0-2-2H8a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h8.5a2 2 0 0 0 2-2v-.2"
          fill="none"
          stroke="var(--accent-ink)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="14" cy="12" r="3" fill="var(--accent-ink)" />
      </svg>
      {word && <span className="font-display text-[17px] font-bold tracking-tight">CollabSpace</span>}
    </span>
  );
}
