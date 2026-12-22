"use client";

import { AlertTriangle, CheckCircle2, CircleHelp, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pct, startTime, timeOfDay } from "@/lib/format";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { inHundred, plainPick } from "@/lib/plain";
import type { CheckLeg, CheckLevel, LegCheck, LineNow, SlipCheck, Swap } from "@/lib/slip-check";
import type { Side } from "@/lib/types";
import { cn } from "@/lib/utils";

const pickWord = (s: Side) => (s === "over" ? "More" : "Less");
const lastName = (name: string) => name.replace(/ (jr|sr|ii|iii|iv)\.?$/i, "").split(" ").slice(-1)[0] ?? name;

const ICON: Record<CheckLevel | "clear", { Icon: typeof CheckCircle2; color: string; word: string }> = {
  stop: { Icon: XCircle, color: "var(--critical)", word: "Fix" },
  look: { Icon: AlertTriangle, color: "var(--warn)", word: "Look" },
  unknown: { Icon: CircleHelp, color: "var(--fg-dim)", word: "Not checked" },
  clear: { Icon: CheckCircle2, color: "var(--good)", word: "Clear" },
};

/**
 * The last look at a slip before its entry goes in: who may sit, which numbers PrizePicks moved and
 * which chances dropped, each with the next-best pick to swap in. One line when nothing is wrong.
 */
export function BeforeYouPlay({
  check,
  lines,
  swaps,
  ready,
  checking,
  checkedAt,
  injuriesAsOf,
  linesAsOf,
  losing,
  onCheck,
  onUse,
  onRemove,
  plain = false,
}: {
  check: SlipCheck;
  /** Each pick's line right now, by leg id. */
  lines: Map<string, LineNow>;
  swaps: Map<string, Swap>;
  /** Every source has answered: until then nothing is called clear or missing. */
  ready: boolean;
  checking: boolean;
  /** When "Check again" last finished. */
  checkedAt: string | null;
  injuriesAsOf: string | null;
  linesAsOf: string | null;
  /** With nothing to fix: what the entry loses anyway, so "nothing to fix" isn't read as "good bet". */
  losing: string | null;
  onCheck: () => void;
  /** Puts a line in a pick's place. */
  onUse: (leg: CheckLeg, c: PickCandidate) => void;
  onRemove: (leg: CheckLeg) => void;
  /** The Simple view's words and sizes. */
  plain?: boolean;
}) {
  const top = ICON[ready ? (check.level ?? "clear") : "unknown"];
  // A green tick reads as a go-ahead, so it's grey on a slip that loses money.
  const topColor = losing ? "var(--fg-dim)" : top.color;
  const asOf = [injuriesAsOf ? `Injuries as of ${timeOfDay(injuriesAsOf)}` : null, linesAsOf ? `lines ${timeOfDay(linesAsOf)}` : null].filter(Boolean).join(", ");
  return (
    <section aria-labelledby="before-title" className="rounded-xl bg-[var(--panel)]">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
        <top.Icon size={17} strokeWidth={2.25} className="mt-px shrink-0" style={{ color: topColor }} aria-hidden />
        <div className="min-w-0 flex-1 basis-[220px]">
          <h2 id="before-title" className="text-[13px] text-[var(--fg-dim)]">
            {check.stage === "logged" ? "Since you logged it" : "Before you play"}
          </h2>
          <p role="status" className="text-[16px] font-medium leading-snug text-[var(--fg)]">
            {ready ? check.headline : "Checking injuries, numbers and prices…"}
          </p>
          {ready && losing ? <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">{losing}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {ready && asOf ? (
            <span className="text-[13px] text-[var(--fg-dim)]">
              {asOf}
              {checkedAt ? ` · checked ${timeOfDay(checkedAt)}` : ""}
            </span>
          ) : null}
          <Button size="sm" variant="ghost" className="px-2" disabled={checking || !ready} onClick={onCheck}>
            <RefreshCw size={12} className={checking ? "animate-spin" : undefined} />
            Check again · free
          </Button>
        </div>
      </div>

      {ready && check.flagged.length ? (
        <ul className="divide-y divide-[var(--grid)] border-t border-[var(--grid)]">
          {check.flagged.map((c) => (
            <Flagged
              key={c.leg.id}
              c={c}
              moved={lines.get(c.leg.id)?.moved?.pick ?? null}
              swap={swaps.get(c.leg.id) ?? null}
              plain={plain}
              locked={check.stage === "logged"}
              onUse={onUse}
              onRemove={onRemove}
            />
          ))}
        </ul>
      ) : null}

      {ready && check.moving ? (
        <p className="border-t border-[var(--grid)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--fg-muted)]">
          Already played it? Then there&apos;s nothing to fix: numbers and prices move both ways after you&apos;re in, and PrizePicks keeps the number you took.{" "}
          {plain ? "Save it with \u201cI played this\u201d" : "Log it to the ledger"}, and the desk only watches for injuries from then on.
        </p>
      ) : null}

      {ready && (check.ifOut || check.unknowns.length) ? (
        <div className="space-y-1 border-t border-[var(--grid)] px-4 py-2.5 text-[14px] leading-relaxed text-[var(--fg-muted)]">
          {check.ifOut ? (
            <p>
              {check.ifOut}{" "}
              <a className="link" href="https://www.prizepicks.com/help-center/dnps-reboots-and-ties" target="_blank" rel="noreferrer">
                PrizePicks&apos; rule
              </a>
            </p>
          ) : null}
          {check.unknowns.map((u) => (
            <p key={u} className="flex gap-1.5">
              <CircleHelp size={13} className="mt-[3px] shrink-0 text-[var(--fg-dim)]" aria-label="Couldn't check" />
              <span>{u}</span>
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Flagged({
  c,
  moved,
  swap,
  plain,
  locked,
  onUse,
  onRemove,
}: {
  c: LegCheck;
  /** The same pick at PrizePicks' new number. */
  moved: PickCandidate | null;
  swap: Swap | null;
  plain: boolean;
  /** The entry is in, so there's nothing left to change. */
  locked: boolean;
  onUse: (leg: CheckLeg, c: PickCandidate) => void;
  onRemove: (leg: CheckLeg) => void;
}) {
  const { leg } = c;
  const { Icon, color, word } = ICON[c.level ?? "look"];
  const text = "text-[14px]";
  return (
    <li className="space-y-1.5 px-4 py-3">
      <div className="flex items-start gap-2">
        <Icon size={14} strokeWidth={2.25} className="mt-[3px] shrink-0" style={{ color }} aria-label={word} />
        <div className="min-w-0">
          <span className="text-[15px] font-medium text-[var(--fg)]">{leg.player}</span>{" "}
          <span className={cn("text-[var(--fg-muted)]", text, !plain && "num")}>{plain ? plainPick(leg) : `${pickWord(leg.side)} ${leg.line} ${leg.stat}`}</span>
          {c.findings.map((f) => (
            <p key={f.kind} className={cn("leading-relaxed text-[var(--fg-muted)]", text)}>
              {f.text}
              {f.detail ? <span className="text-[var(--fg-dim)]"> ESPN: {f.detail}</span> : null}
            </p>
          ))}
          {swap && !locked ? (
            plain ? (
              <p className={cn("leading-relaxed text-[var(--fg-muted)]", text)}>
                Next best: <span className="text-[var(--fg)]">{swap.c.player}</span>, {plainPick(swap.c)} ({startTime(swap.c.startsAt)}). Hits about{" "}
                {inHundred(countedOf(swap.c))} times in 100.
                {swap.bent.includes("same_game") ? " It's in the same game as another of your picks." : ""}
              </p>
            ) : (
              <p className={cn("leading-relaxed text-[var(--fg-muted)]", text)}>
                Next best: <span className="text-[var(--fg)]">{swap.c.player}</span>{" "}
                <span className="num">
                  {pickWord(swap.c.side)} {swap.c.line} {swap.c.stat}
                </span>{" "}
                ({startTime(swap.c.startsAt)}), counted <span className="num text-[var(--fg)]">{pct(countedOf(swap.c))}</span>
                {swap.c.adjusted ? ", odds-adjusted" : ""}
                {swap.bent.includes("same_game") ? ", shares a game with another pick" : ""}.
              </p>
            )
          ) : null}
        </div>
      </div>
      {locked ? null : (
        <div className="flex flex-wrap gap-2 pl-[22px]">
          {moved ? (
            <Button size="sm" onClick={() => onUse(leg, moved)}>
              Use {pickWord(moved.side)} {moved.line}
            </Button>
          ) : null}
          {swap ? (
            <Button size="sm" variant={moved ? "secondary" : "default"} onClick={() => onUse(leg, swap.c)}>
              Swap in {lastName(swap.c.player)}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => onRemove(leg)} aria-label={`Remove ${leg.player}`}>
            Remove
          </Button>
        </div>
      )}
    </li>
  );
}
