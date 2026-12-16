/** The top of an Analysis page: what it is, in a sentence or two, and what you can do to all of it. */
export function PageHead({ title, actions, children }: { title: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-1">
      <div className="min-w-0">
        <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">{title}</h1>
        {children ? <p className="mt-1 max-w-[72ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">{children}</p> : null}
      </div>
      {actions}
    </div>
  );
}
