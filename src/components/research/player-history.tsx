"use client";

import { usePlayerContext } from "@/lib/client/context";
import { usePlayerLogs } from "@/lib/client/player-logs";
import { useStreakStudy } from "@/lib/client/streaks";
import { injuryLabel, LEVEL_WORD, type InjuryNote, type PlayerContext } from "@/lib/context";
import { dayLabel, pct, stamp } from "@/lib/format";
import { forSide, recentRate, researchLeague, researchLine, researchNotes, type HitCount, type Mark, type ResearchSide } from "@/lib/research";
import { findCell, type StreakSide, type StreakStudy } from "@/lib/streaks";
import { cn } from "@/lib/utils";

const MINUTES_LABEL: Record<string, string> = { NBA: "Minutes", NHL: "Ice time" };

/** "7/10", or "2/4, 6 tied" when some landed exactly on a whole-number line. */
export function recentText(marks: Mark[]): string {
  const r = recentRate(marks);
  return `${r.decided ? `${r.hits}/${r.decided}` : "—"}${r.ties ? `, ${r.ties} tied` : ""}`;
}

/** Last games against the line, oldest on the left so it reads like a timeline. */
export function Strip({ marks, values }: { marks: Mark[]; values: number[] }) {
  const items = marks.map((m, i) => ({ m, v: values[i] })).reverse();
  return (
    <span className="inline-flex items-center gap-[2px]" aria-hidden>
      {items.map((it, i) => (
        <span
          key={i}
          title={`${it.v}`}
          className={cn("h-3 w-[7px] rounded-[2px]", it.m === "hit" ? "bg-[var(--pos)]" : it.m === "push" ? "bg-[var(--fg-dim)]" : "bg-[var(--panel-3)]")}
        />
      ))}
    </span>
  );
}

/**
 * A run of 3+ games one way, set against the study of what happened after
 * runs like it: does the streak say anything about the next game?
 */
export function streakSentence(
  study: StreakStudy | null,
  league: string,
  run: { side: StreakSide; length: number },
  played: StreakSide,
): { text: string; note: string | undefined } {
  const words = run.side === "over" ? "overs" : "unders";
  const lead = `${run.length} straight ${words}${run.side === played ? "" : ", against this pick"}.`;
  const found = findCell(study, league, run.side, run.length);
  const continued = found?.cell.continued;
  const usual = found?.cell.usual;
  if (!found || continued == null || usual == null) return { text: lead, note: undefined };
  const diff = (continued - usual) * 100;
  const how = Math.abs(diff) < 2 ? "about as often as usual" : diff > 0 ? "a little more often than usual" : "less often than usual";
  return {
    text: `${lead} After ${found.cell.k}+ straight ${words}, ${league} players went ${run.side} again ${pct(continued, 0)} of the time vs ${pct(usual, 0)} in all their games (${how}, ${found.cell.events.toLocaleString()} streaks). A streak doesn't make the other side due.`,
    note: study?.note,
  };
}

export function StreakCheck(props: { study: StreakStudy | null; league: string; run: { side: StreakSide; length: number }; played: StreakSide }) {
  const { text, note } = streakSentence(props.study, props.league, props.run, props.played);
  return <li title={note}>~ {text}</li>;
}

export const hitText = (h: Pick<HitCount, "hits" | "n" | "pushes">) => (h.n - h.pushes > 0 ? `${h.hits}/${h.n - h.pushes}` : "—");

function Stat({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <div className={cn("text-[12px]", strong ? "text-[var(--accent)]" : "text-[var(--fg-dim)]")}>{label}</div>
      <div className="num text-[14px] text-[var(--fg)]">{children}</div>
    </div>
  );
}

const names = (list: InjuryNote[], n = 4) =>
  list
    .slice(0, n)
    .map((i) => (i.level === "out" ? i.player : `${i.player} (${LEVEL_WORD[i.level]})`))
    .join(", ") + (list.length > n ? `, +${list.length - n} more` : "");

const heading = (list: InjuryNote[]) => (list.every((i) => i.level === "out") ? "out" : "injuries");

/**
 * What the game logs can't see: the injury report (the player's own listing,
 * teammates and opponents out), the week's player news with anything worth a
 * second look, and where tonight's game is. From ESPN; missing pieces say so.
 */
export function GameContext({ ctx, className }: { ctx: PlayerContext | null | undefined; className?: string }) {
  if (ctx === undefined) return <div className={cn("text-[12px] text-[var(--fg-dim)]", className)}>Checking the injury report and news…</div>;
  if (ctx === null) {
    return <div className={cn("text-[12px] text-[var(--fg-dim)]", className)}>Injury report and news unavailable right now: check them before you play.</div>;
  }
  const inj = ctx.injury;
  const serious = inj != null && ["out", "ir", "doubtful"].includes(inj.level);
  const team = ctx.team ?? "Team";
  const opp = ctx.opponent ?? "Opponent";
  const venue =
    ctx.venue === "home"
      ? `Tonight: home vs ${opp}`
      : ctx.venue === "away"
        ? `Tonight: away at ${opp}`
        : ctx.venue === "neutral"
          ? `Tonight: neutral site vs ${opp}`
          : null;
  const rec = (who: string, r: PlayerContext["teamRecord"], where: "home" | "road" | null) =>
    r ? (where && r[where] ? `${who} ${r[where]} ${where === "home" ? "at home" : "on the road"}` : r.total ? `${who} ${r.total}` : null) : null;
  const myWhere = ctx.venue === "home" ? "home" : ctx.venue === "away" ? "road" : null;
  const oppWhere = ctx.venue === "home" ? "road" : ctx.venue === "away" ? "home" : null;
  const records = [rec(team, ctx.teamRecord, myWhere), rec(opp, ctx.oppRecord, oppWhere)].filter(Boolean);
  return (
    <div className={cn("space-y-1 text-[13px] text-[var(--fg-muted)]", className)}>
      {inj ? (
        <div
          role="status"
          className={cn("rounded border px-2 py-1", serious ? "border-[var(--neg)] text-[var(--neg)]" : "border-[var(--warn)] text-[var(--warn)]")}
        >
          <span className="font-medium">Injury report: {injuryLabel(inj)}.</span> {inj.note}
          {inj.updated ? <span className="opacity-80"> (updated {stamp(inj.updated)})</span> : null}
        </div>
      ) : ctx.asOf.injuries ? (
        <div>Not on the injury report.</div>
      ) : (
        <div className="text-[var(--warn)]">Injury report unavailable: check it before you play.</div>
      )}
      {venue ? (
        <div>
          {venue}
          {records.length ? <span className="text-[var(--fg-dim)]"> · {records.join(" · ")}</span> : null}
        </div>
      ) : null}
      {ctx.teammatesOut.length ? <div>{team} {heading(ctx.teammatesOut)}: {names(ctx.teammatesOut)}</div> : null}
      {ctx.opponentsOut.length ? <div>{opp} {heading(ctx.opponentsOut)}: {names(ctx.opponentsOut)}</div> : null}
      {ctx.flags.length ? (
        <div className="text-[var(--warn)]">News to check: {ctx.flags.join(", ")}</div>
      ) : null}
      {ctx.news.slice(0, 2).map((n) => (
        <div key={n.at + n.headline} className="text-[12px]">
          <span className="text-[var(--fg-dim)]">{dayLabel(n.at)}:</span> {n.headline}
        </div>
      ))}
      <div className="text-[12px] text-[var(--fg-dim)]">
        Injuries, news and records: ESPN
        {ctx.asOf.injuries ? `, read ${stamp(ctx.asOf.injuries)}` : ""}. A listing can change right up to tip-off.
      </div>
    </div>
  );
}

/**
 * How a player has done against one line over the last two seasons, for the
 * side being played: last 10, this season, last season, head-to-head, and the
 * reasons that stand out. Free (ESPN game logs).
 */
export function PlayerHistory({
  league,
  player,
  team,
  opponent,
  stat,
  line,
  side,
  startsAt,
  market,
  className,
}: {
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: ResearchSide;
  startsAt: string | null;
  /** The market's chance for this side, to flag disagreement. */
  market: number | null;
  className?: string;
}) {
  const rl = researchLeague(league);
  const logs = usePlayerLogs(league, player, team, rl != null);
  const ctx = usePlayerContext({ league, player, team, opponent, startsAt }, rl != null);
  const tonight = ctx?.venue === "home" || ctx?.venue === "away" ? ctx.venue : null;
  const study = useStreakStudy(rl != null);
  const word = side === "over" ? "More" : "Less";
  const head = (
    <div className="mb-2 text-[13px] text-[var(--fg-muted)]">
      Player history · {word} {line} {stat} <span className="text-[var(--fg-dim)]">(counts are games {word} would have won)</span>
    </div>
  );
  if (!rl) return null;
  if (!logs) {
    return (
      <div className={cn("rounded-lg bg-[var(--panel-2)] p-3 text-[13px]", className)}>
        {head}
        <GameContext ctx={ctx} className="mb-2" />
        <div className="text-[var(--fg-dim)]">Reading two seasons of game logs…</div>
      </div>
    );
  }
  if ("error" in logs) {
    return (
      <div className={cn("rounded-lg bg-[var(--panel-2)] p-3 text-[13px]", className)}>
        {head}
        <GameContext ctx={ctx} className="mb-2" />
        <div className="text-[var(--fg-dim)]">{logs.error}. History isn&apos;t available for this player.</div>
      </div>
    );
  }
  const r = forSide(researchLine(rl, stat, line, logs.logs, opponent, startsAt), side);
  if (!r.supported) {
    return (
      <div className={cn("rounded-lg bg-[var(--panel-2)] p-3 text-[13px]", className)}>
        {head}
        <GameContext ctx={ctx} className="mb-2" />
        <div className="text-[var(--fg-dim)]">ESPN&apos;s game logs don&apos;t have {stat}.</div>
      </div>
    );
  }
  const notes = researchNotes(r, line, market, MINUTES_LABEL[rl] ?? "Minutes", side, tonight);
  // The run going into this game, on whichever side it fell.
  const run =
    r.streak && r.streak.mark !== "push" && r.streak.length >= 3
      ? { side: (r.streak.mark === "hit") === (side === "over") ? ("over" as const) : ("under" as const), length: r.streak.length }
      : null;
  const { good, bad } = notes;
  const last10 = recentRate(r.last10);
  return (
    <div className={cn("rounded-lg bg-[var(--panel-2)] p-3 text-[13px]", className)}>
      {head}
      <GameContext ctx={ctx} className="mb-2.5" />
      <div className="grid grid-cols-4 gap-x-3 gap-y-2 sm:grid-cols-8">
        <Stat label="Last 10">
          {last10.decided ? `${last10.hits}/${last10.decided}` : "—"}
          {last10.ties ? <span className="block text-[12px] leading-tight text-[var(--fg-dim)]">{last10.ties} tied</span> : null}
        </Stat>
        <Stat label={r.thisSeason.label ?? "This season"}>{hitText(r.thisSeason)}</Stat>
        <Stat label={r.lastSeason.label ?? "Last season"}>{hitText(r.lastSeason)}</Stat>
        <Stat label={opponent ? `vs ${r.h2h.opp}` : "Head-to-head"}>{hitText(r.h2h)}</Stat>
        <Stat label="Avg last 10">{r.avg.last10?.toFixed(1) ?? "—"}</Stat>
        <Stat label="History">{pct(r.history, 0)}</Stat>
        <Stat label={tonight === "home" ? "Home · tonight" : "Home"} strong={tonight === "home"}>
          {hitText(r.venue.home)}
        </Stat>
        <Stat label={tonight === "away" ? "Away · tonight" : "Away"} strong={tonight === "away"}>
          {hitText(r.venue.away)}
        </Stat>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Strip marks={r.last10} values={r.last10Values} />
        <span className="num text-[12px] text-[var(--fg-dim)]">
          {[...r.last10Values].reverse().join(" · ")}
          {r.last10Values.length > 1 ? " (newest last)" : ""}
        </span>
      </div>
      {good.length || bad.length || run ? (
        <ul className="mt-2 space-y-0.5 text-[13px] text-[var(--fg-muted)]">
          {good.slice(0, 3).map((s) => (
            <li key={s}>+ {s}</li>
          ))}
          {bad.slice(0, 3).map((s) => (
            <li key={s}>− {s}</li>
          ))}
          {run ? <StreakCheck study={study} league={rl} run={run} played={side} /> : null}
        </ul>
      ) : null}
      <div className="mt-2 text-[12px] text-[var(--fg-dim)]">
        {r.games} games from ESPN ({logs.seasons.join(", ")}). History is evidence, not a price: it can&apos;t see injuries or role changes.
      </div>
    </div>
  );
}
