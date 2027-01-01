/** Two cursors meeting head to head: two people on the same piece of work. */
export function Logo({ size = 24, word = true }: { size?: number; word?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden={word} role="img" aria-label="CollabSpace">
        <rect width="24" height="24" rx="6" fill="var(--accent)" />
        <path d="M5 5l8.2 2.6-3.6 1.7-1.7 3.6z" fill="var(--accent-ink)" />
        <path d="M19 19l-8.2-2.6 3.6-1.7 1.7-3.6z" fill="var(--accent-ink)" opacity=".72" />
      </svg>
      {word && <span className="font-display text-[17px] font-bold tracking-tight">CollabSpace</span>}
    </span>
  );
}
