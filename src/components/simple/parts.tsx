"use client";

import { ChevronDown, RefreshCw, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { VerdictChip } from "@/components/simple/verdict";
import { Button } from "@/components/ui/button";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { ageSeconds, ago, lineFreshness, timeOfDay } from "@/lib/format";
import { VERDICT_MEANS } from "@/lib/plain";
import type { PregameStatus } from "@/lib/pregame";
import { cn } from "@/lib/utils";

/** One surface, no border: what the Simple pages are built from. */
export function Panel({ className, children, ...rest }: React.ComponentProps<"section">) {
  return (
    <section className={cn("rounded-xl bg-[var(--panel)]", className)} {...rest}>
      {children}
    </section>
  );
}

export function Heading({ children, note, className }: { children: React.ReactNode; note?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5", className)}>
      <h2 className="text-[18px] font-semibold text-[var(--fg)]">{children}</h2>
      {note ? <span className="text-[13px] text-[var(--fg-dim)]">{note}</span> : null}
    </div>
  );
}

/** Until saved lines, prices and the injury report are in. */
export function Checking({ className }: { className?: string }) {
  return (
    <Panel className={cn("px-4 py-5 sm:px-6", className)} role="status">
      <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Checking today&apos;s picks…</h1>
      <p className="mt-1.5 text-[15px] text-[var(--fg-muted)]">Reading prices, lines and injury reports. This takes a few seconds.</p>
      <div className="mt-5 h-2.5 w-full animate-pulse rounded-full bg-[var(--panel-3)]" />
    </Panel>
  );
}

/** When the prices are from, said as old when they are, and the free way to get newer ones. */
export function PricesAsOf({ desk, className }: { desk: Pick<ReturnType<typeof useDeskLines>, "pricesAsOf" | "now" | "checking" | "checkAgain" | "readingBooks" | "ready" | "cheat">; className?: string }) {
  const { pricesAsOf, now } = desk;
  const board = desk.cheat.data?.pregame?.board;
  const age = now && pricesAsOf ? ageSeconds(pricesAsOf, now) : null;
  const old = age != null && lineFreshness(age) === "stale";
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--fg-dim)]", className)}>
      <span>
        {pricesAsOf ? `Prices from ${timeOfDay(pricesAsOf)}${old ? `, ${ago(age)}: check again before you play anything` : ""}` : desk.ready ? "The desk can't reach its prices right now" : "Getting the latest prices…"}
        {board ? `. All ${board.lines.toLocaleString()} normal PrizePicks lines from ${timeOfDay(board.at)}` : ""}
        {desk.readingBooks ? ". Reading newer ones now; this page updates by itself" : ""}
      </span>
      <Button variant="ghost" size="sm" className="-ml-2 h-9 px-2 text-[13px]" disabled={desk.checking || !desk.ready} onClick={() => void desk.checkAgain()}>
        <RefreshCw size={14} className={desk.checking ? "animate-spin" : undefined} aria-hidden /> Check again (free)
      </Button>
    </div>
  );
}

/** Next to what the desk is waiting for: your phone can say when it's there. Nothing once that's on. */
export function AlertsLink({ pregame }: { pregame: PregameStatus | undefined }) {
  return pregame && !pregame.off && pregame.alerts === false ? (
    <Link href="/settings#alerts" className="link">
      Get an alert on your phone instead
    </Link>
  ) : null;
}

/** A way in for a pick someone else suggested. */
export function LookUpBox({ className }: { className?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const id = useId();
  return (
    <form
      className={cn("rounded-xl bg-[var(--panel)] px-4 py-3.5", className)}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `/players?q=${encodeURIComponent(q.trim())}` : "/players");
      }}
    >
      <label htmlFor={id} className="text-[15px] font-medium text-[var(--fg)]">
        Already have a pick in mind?
      </label>
      <div className="mt-2 flex gap-2">
        <span className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" aria-hidden />
          <input
            id={id}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Player or team"
            className="h-10 w-full rounded-lg bg-[var(--panel-3)] pl-9 pr-3 text-[16px] text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          />
        </span>
        <Button variant="secondary" className="h-10" type="submit">
          Look it up
        </Button>
      </div>
    </form>
  );
}

/** What each label means, folded away once you know. */
export function LabelKey() {
  return (
    <details className="group/key rounded-xl bg-[var(--panel)]">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-4 py-3.5 text-[15px] font-medium text-[var(--fg)] [&::-webkit-details-marker]:hidden">
        What the labels mean
        <ChevronDown size={18} className="text-[var(--fg-dim)] transition-transform group-open/key:rotate-180" aria-hidden />
      </summary>
      <ul className="space-y-3.5 px-4 pb-4">
        {(Object.keys(VERDICT_MEANS) as (keyof typeof VERDICT_MEANS)[]).map((v) => (
          <li key={v} className="space-y-1">
            <VerdictChip verdict={v} />
            <p className="text-[14px] leading-relaxed text-[var(--fg-muted)]">{VERDICT_MEANS[v]}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
