import type { LucideIcon } from "lucide-react";
import { CopyName } from "@/components/simple/copy-name";
import { Standing } from "@/components/simple/standing";
import { backOnTen, inHundred, needInHundred, plainStat, whereWords } from "@/lib/plain";
import type { PlayLeg } from "@/lib/plays";
import type { Side } from "@/lib/types";
import { cn } from "@/lib/utils";

/** What the pages in the Simple view are built from: a ticket, torn where the picks end and what they come to begins. */
export function Ticket({ className, children, ...rest }: React.ComponentProps<"section">) {
  return (
    <section className={cn("rounded-[20px] bg-[var(--panel)] lg:rounded-[22px]", className)} {...rest}>
      {children}
    </section>
  );
}

export function Tear() {
  const hole = "absolute h-[22px] w-[22px] rounded-full bg-[var(--bg)] lg:h-[26px] lg:w-[26px]";
  return (
    <div className="relative flex h-[22px] items-center lg:h-[26px]" aria-hidden>
      <span className={cn(hole, "-left-[11px] lg:-left-[13px]")} />
      <span className="mx-5 flex-1 border-t-[3px] border-dotted border-[var(--axis)] lg:mx-[26px]" />
      <span className={cn(hole, "-right-[11px] lg:-right-[13px]")} />
    </div>
  );
}

/** A line across the top of a ticket. */
export function Strip({ Icon, children }: { Icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="px-[18px] pt-3.5 lg:px-[26px] lg:pt-5">
      <p className="flex items-center gap-[9px] rounded-[10px] bg-[var(--tint)] px-3 py-2.5 text-[15px] font-bold leading-[19px] text-[var(--tint-fg)]">
        <Icon size={18} strokeWidth={2.25} className="shrink-0" aria-hidden />
        {children}
      </p>
    </div>
  );
}

/** Up for More and down for Less. It only goes next to the word. */
export function Way({ side, className }: { side: Side; className?: string }) {
  return (
    <svg viewBox="0 0 22 22" className={cn("shrink-0", className)} aria-hidden>
      {side === "over" ? <path d="M11 2 21 19H1Z" fill="var(--pos)" /> : <path d="M11 20 1 3h20Z" fill="var(--neg)" />}
    </svg>
  );
}

/** A few words in a box, next to a pick: "Usually 31.5". */
export function Tag({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("shrink-0 whitespace-nowrap rounded-md bg-[var(--tint)] px-2 py-[3px] text-[14px] font-bold leading-5 text-[var(--tint-fg)] lg:text-[15px]", className)}>{children}</span>;
}

/**
 * How often a pick hits, out of 100, against what it needs. The bar has to reach the mark, and the words beside it
 * say the same. Without a mark the picks of an entry count together. Green only when it's good enough.
 */
export function HitBar({ p, need, className }: { p: number; need?: number | null; className?: string }) {
  const bar = need == null ? null : needInHundred(need);
  const hits = inHundred(p, need ?? undefined);
  return (
    <span className={cn("flex items-center gap-3 lg:gap-3.5", className)}>
      <span className="relative h-3 min-w-0 flex-1 rounded-full bg-[var(--grid)] lg:h-3.5" aria-hidden>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${hits}%`, background: bar == null || hits >= bar ? "var(--accent)" : "var(--fg-dim)" }} />
        {bar == null ? null : <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 bg-[var(--fg-strong)]" style={{ left: `${bar}%` }} />}
      </span>
      <span className="shrink-0 whitespace-nowrap text-[15px] lg:text-[16px]">
        <strong>{hits} in 100</strong>
        {bar == null ? null : `, needs ${bar}`}
      </span>
    </span>
  );
}

/** Who, and where to find them: under the name when the two don't fit next to each other. `copy`: they have to be looked up in the app, so the name can be copied. */
function Who({ leg, now, small, copy }: { leg: Pick<PlayLeg, "player" | "as" | "team" | "opponent" | "game" | "league" | "startsAt" | "stat">; now: number; small?: boolean; copy?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2.5">
      <h3 className={cn("min-w-0 font-bold", small ? "text-[17px] leading-[22px]" : "text-[18px] leading-[23px] lg:text-[20px] lg:leading-[26px]")}>
        {copy ? <CopyName name={leg.player} as={leg.as} /> : leg.player}
      </h3>
      <span className="min-w-0 text-[14px] text-[var(--fg-dim)] lg:text-[15px]">{whereWords(leg, now)}</span>
    </div>
  );
}

const tagOf = (leg: PlayLeg) => (leg.usual != null ? `Usually ${leg.usual}` : (leg.shows ?? null));

/** A pick on a ticket, as big as it gets. `standing`: say it when it's yours already, or was something else before. `copy`: see Who. */
export function TicketLeg({ leg, now, standing, copy }: { leg: PlayLeg; now: number; standing?: boolean; copy?: boolean }) {
  const tag = tagOf(leg);
  return (
    <li className="mx-[18px] border-t border-[var(--grid)] py-3.5 first:border-t-0 first:pt-4 last:pb-4 lg:mx-[26px] lg:py-5 lg:first:pt-[22px] lg:last:pb-[22px]">
      <Who leg={leg} now={now} copy={copy} />
      <p className="mt-1 flex items-center gap-[9px] lg:mt-1.5 lg:gap-[11px]">
        <Way side={leg.side} className="h-[22px] w-[22px] lg:h-[26px] lg:w-[26px]" />
        <span className="big text-[31px] leading-9 lg:text-[40px] lg:leading-[44px]">
          {leg.press} than {leg.line}
        </span>
      </p>
      <div className="mt-0.5 flex items-center justify-between gap-3 lg:mt-1">
        <span className="text-[16px] leading-6 lg:text-[18px] lg:leading-[26px]">{plainStat(leg.stat)}</span>
        {tag ? <Tag>{tag}</Tag> : null}
      </div>
      {leg.c && standing ? <Standing pick={leg.c} className="mt-0.5" /> : null}
      <HitBar p={leg.chance} need={leg.need} className="mt-2 lg:mt-3" />
    </li>
  );
}

/** A pick in a line or two, where there are more of them. `end`: something to do with it, at its right. */
export function SmallLeg({
  leg,
  now,
  note,
  size = 25,
  copy,
  end,
}: {
  leg: Pick<PlayLeg, "player" | "as" | "team" | "opponent" | "game" | "league" | "startsAt" | "side" | "press" | "line" | "stat">;
  now: number;
  note?: React.ReactNode;
  size?: 21 | 25;
  copy?: boolean;
  end?: React.ReactNode;
}) {
  const stat = plainStat(leg.stat);
  // "points + rebounds + assists" still fits on a phone's line at this size.
  const big = size === 21 ? "text-[21px] leading-[26px]" : stat.length > 24 ? "text-[22px] leading-7" : "text-[25px] leading-[30px]";
  return (
    <>
      <Who leg={leg} now={now} small copy={copy} />
      <p className="mt-[3px] flex items-baseline gap-2">
        <Way side={leg.side} className={cn("translate-y-0.5", size === 25 ? "h-[19px] w-[19px]" : "h-4 w-4")} />
        <span className={cn("big min-w-0", big)}>
          {leg.press} than {leg.line} <span className="inline-block">{stat}</span>
        </span>
      </p>
      {note || end ? (
        <div className="mt-[3px] flex items-center justify-between gap-3 text-[15px] leading-5">
          <p className="min-w-0">{note}</p>
          {end}
        </div>
      ) : null}
    </>
  );
}

/** The same for a pick of a play: how often it hits, and what's usual when it's lowered. */
export const legNote = (leg: PlayLeg): React.ReactNode => {
  const tag = tagOf(leg);
  return (
    <>
      <strong>{inHundred(leg.chance, leg.need ?? undefined)} in 100</strong>
      {tag ? `. ${tag}` : ""}
    </>
  );
};

/** Below the tear: what the picks come to, and what that makes of the money put in. `loses`: less than that. */
export function Total({ said, label, value, loses }: { said: string; label: string; value: string; loses: boolean }) {
  return (
    <div className="flex items-end justify-between gap-4 text-[15px] leading-5 lg:text-[16px] lg:leading-[22px]">
      <p className="max-w-[24ch] text-balance">{said}</p>
      <p className="shrink-0 text-right">
        {label}
        <br />
        <strong className={cn("big text-[24px] leading-[26px] lg:text-[30px] lg:leading-8", loses && "text-[var(--neg)]")}>{value}</strong>
      </p>
    </div>
  );
}

/** How often it hits and what it pays, and what that makes of $10. `at`: only at that payout, when the app may show less. */
export const ComesTo = ({ said, back, at }: { said: string; back: number; at?: string }) => (
  <Total said={said} label={at ? `At ${at}, $10 becomes` : "On average $10 becomes"} value={backOnTen(back)} loses={back < 1} />
);

/** The thing to do next and what goes with it: under each other on a phone, or once it's played, and beside each other where there's room. */
export function Buttons({ saved, children }: { saved: boolean; children: React.ReactNode }) {
  return <div className={cn("flex flex-col gap-3", !saved && "lg:flex-row lg:[&>*]:flex-1 lg:[&>a]:flex-[1.2]")}>{children}</div>;
}

/** What's below the tear. */
export function Stub({ children }: { children: React.ReactNode }) {
  return <div className="space-y-3 px-[18px] pb-[18px] pt-2 lg:space-y-4 lg:px-[26px] lg:pb-[26px] lg:pt-2.5">{children}</div>;
}
