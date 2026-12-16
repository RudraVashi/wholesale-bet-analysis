/** Neutral shapes while a page finds out which view to show and loads it. */
export function PageSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <div className="h-40 animate-pulse rounded-xl bg-[var(--panel)]" />
      <div className="h-24 animate-pulse rounded-xl bg-[var(--panel)]" />
      <div className="h-24 animate-pulse rounded-xl bg-[var(--panel)]" />
    </div>
  );
}
