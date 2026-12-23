"use client";

import { ChevronDown, ChevronRight, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { Children } from "react";
import { VerdictChip } from "@/components/simple/verdict";
import { Button } from "@/components/ui/button";
import { Details } from "@/components/ui/details";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { useLedger } from "@/lib/client/desk";
import { ageSeconds, ago, lineFreshness, money, timeOfDay } from "@/lib/format";
import { settledResult } from "@/lib/ledger";
import { VERDICT_MEANS } from "@/lib/plain";
import type { PregameStatus } from "@/lib/pregame";
import type { PayoutTable } from "@/lib/types";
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
      <h2 className="heading">{children}</h2>
      {note ? <span className="text-[14px] text-[var(--fg-dim)]">{note}</span> : null}
    </div>
  );
}

/** Two columns where there's room: the answer, and everything else. One under the other on a phone. */
export const COLUMNS = "grid gap-x-9 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]";

/** A page in two columns: what it says first with what's worth knowing beside it, and the list. On a phone the list comes in between. */
export function Columns({ head, aside, children }: { head: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn(COLUMNS, "lg:grid-rows-[auto_1fr]")}>
      {head}
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">{children}</div>
      {aside ? <div className="min-w-0">{aside}</div> : null}
    </div>
  );
}

/** "3-pick" stays on one line. */
const whole = (n: React.ReactNode) => (typeof n === "string" ? n.replace(/(\d)-pick/g, "$1\u2011pick") : n);

/** What a page says first, and the sentence under it. */
export function Headline({ children, id, className, title }: { title: React.ReactNode; id?: string; className?: string; children?: React.ReactNode }) {
  return (
    <div className={className}>
      <h1 id={id} className="headline">
        {title}
      </h1>
      {children ? <div className="mt-1.5 max-w-[60ch] text-[16px] leading-[22px] text-[var(--fg-muted)] lg:mt-2.5 lg:text-[17px] lg:leading-6">{Children.map(children, whole)}</div> : null}
    </div>
  );
}

const ROW = "flex min-h-[52px] items-center justify-between gap-3 py-2.5 text-[16px] font-bold leading-snug lg:text-[17px]";
const NOTE = "ml-auto text-right text-[14px] font-normal text-[var(--fg-dim)]";

/** A line of its own that leads to another page. */
export function RowLink({ href, note, children }: { href: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn(ROW, "border-t border-[var(--grid)] hover:text-[var(--fg-strong)]")}>
      {children}
      {note ? <span className={NOTE}>{note}</span> : null}
      <ChevronRight size={20} className="shrink-0 text-[var(--fg-dim)]" aria-hidden />
    </Link>
  );
}

/** The same, opening right there. */
export function Fold({ title, note, id, open, className, children }: { title: React.ReactNode; note?: React.ReactNode; id?: string; open?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div id={id} className={cn("scroll-mt-20 border-t border-[var(--grid)]", className)}>
      <Details
        className="group/fold"
        open={open}
        summary={
          <summary className={cn(ROW, "cursor-pointer list-none hover:text-[var(--fg-strong)] [&::-webkit-details-marker]:hidden")}>
            <span>{title}</span>
            {note ? <span className={NOTE}>{note}</span> : null}
            <ChevronDown size={20} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/fold:rotate-180" aria-hidden />
          </summary>
        }
      >
        <div className="pb-6 pt-1">{children}</div>
      </Details>
    </div>
  );
}

/** And one that does something. */
export function RowButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn(ROW, "w-full border-t border-[var(--grid)] text-left hover:text-[var(--fg-strong)]")}>
      {children}
    </button>
  );
}

/** One of a few, side by side. `text`: what's on it, when that isn't enough to say what it is, `name` does. */
export function Segments<T extends string | number>({ label, options, value, onChange, className }: { label: string; options: { value: T; text: React.ReactNode; name?: string }[]; value: T | null; onChange: (value: T) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("flex gap-1 rounded-xl bg-[var(--panel-2)] p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          aria-label={o.name}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-11 flex-1 rounded-[14px] px-2 text-[15px]",
            o.value === value ? "bg-[var(--chosen)] font-bold text-[var(--fg-strong)]" : "font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)]",
          )}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** A few lines you can put away, with an × in the corner. */
export function Note({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <section className="relative rounded-xl bg-[var(--bar)] px-[18px] pb-4 pr-12 pt-4" aria-label={title}>
      <h2 className="text-[17px] font-bold">{title}</h2>
      {children}
      <button
        type="button"
        onClick={onClose}
        className="absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-lg text-[var(--fg-dim)] hover:text-[var(--fg)]"
        aria-label="Got it, hide this"
      >
        <X size={20} />
      </button>
    </section>
  );
}

/** Picks that aren't good enough, set back from the ones that are. */
export function Nearest({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="nearest" className="overflow-hidden rounded-[20px] bg-[var(--bar)] lg:rounded-[22px]">
      <div className="px-4 pb-1.5 pt-4 lg:px-5 lg:pt-5">
        <h2 id="nearest" className="heading">
          {title}
        </h2>
        <p className="mt-0.5 text-[15px] leading-[21px] text-[var(--fg-muted)]">{note}</p>
      </div>
      {children}
    </section>
  );
}

/** What you have riding. An entry's own `result` stays open: it's settled by its picks. */
export function YoursOpen({ payouts }: { payouts: PayoutTable }) {
  const { bets } = useLedger();
  const open = bets.filter((b) => settledResult(b, payouts) === "open");
  return open.length ? (
    <RowLink href="/ledger" note={money(open.reduce((s, b) => s + b.stake, 0), 2).replace(/\.00$/, "")}>
      You&apos;re in on {open.length} {open.length === 1 ? "entry" : "entries"}
    </RowLink>
  ) : null;
}

/** Until saved lines, prices and the injury report are in. */
export function Checking({ className }: { className?: string }) {
  return (
    <div className={className} role="status">
      <Headline title="Checking the picks…">Reading prices, numbers and injury reports. This takes a few seconds.</Headline>
      <Panel className="mt-4 h-[340px] max-w-[560px] animate-pulse" aria-hidden />
    </div>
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

/** What each label means. */
export function LabelKey() {
  return (
    <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {(Object.keys(VERDICT_MEANS) as (keyof typeof VERDICT_MEANS)[]).map((v) => (
        <li key={v} className="space-y-1">
          <VerdictChip verdict={v} />
          <p className="max-w-[52ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{VERDICT_MEANS[v]}</p>
        </li>
      ))}
    </ul>
  );
}
