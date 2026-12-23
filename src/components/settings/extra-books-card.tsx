"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status";
import { useExtraBooks } from "@/lib/client/desk";
import { newestExtraRead } from "@/lib/extra-books";
import { ago, ageSeconds, clock, utcDate } from "@/lib/format";
import { bookLabel, type ExtraSourceHealth } from "@/lib/types";

const KEY_NAME: Record<ExtraSourceHealth["source"], string> = {
  propline: "PROPLINE_API_KEY",
  parlay: "PARLAY_API_KEY",
  sgo: "SPORTSGAMEODDS_API_KEY",
  oddspapi: "ODDSPAPI_API_KEY",
};

const PLAN: Record<ExtraSourceHealth["source"], string> = {
  propline:
    "Free plan: 1,000 requests a day. One reads a league's prices at every book, with PrizePicks' whole board and its discounts: every 2 minutes from an hour and a half before a game, every 3 earlier in the day and every 20 at night. On days with a lot of games the earlier hours get fewer.",
  parlay:
    "Free plan: 1,000 credits a month. PrizePicks' lines and the sportsbooks' prices on one game take 3: every 10 minutes from an hour and 40 minutes before it, once an hour earlier, and less often when a day would take more than a third of what's left. Not for college football.",
  sgo: "Free plan: 2,500 objects a month (each game in an answer counts once), prices updated every 10 minutes. Up to a quarter of a day's share goes to last night's finished games, which teach the desk (see Track record).",
  oddspapi: "Free plan: 250 requests a month; one request reads Pinnacle for every league at once, right after PrizePicks' board.",
};

/** What the others still do while PropLine has the prices. */
const STANDING_BY: Partial<Record<ExtraSourceHealth["source"], string>> = {
  parlay: "Standing by. It fills in for PropLine when that hasn't answered for 5 minutes, or is out of requests for the day.",
  sgo: "Standing by while PropLine answers. It's only asked where the sportsbooks opened, once for each game.",
  oddspapi: "Standing by while PropLine answers. It's only read for tennis.",
};

function SourceBlock({ s, now, standingBy }: { s: ExtraSourceHealth; now: number; standingBy?: string }) {
  if (!s.configured) {
    return (
      <div>
        <div className="font-medium text-[var(--fg)]">{s.label}</div>
        <div className="text-[var(--fg-dim)]">
          Not set up. Add <code className="num">{KEY_NAME[s.source]}</code> to <code className="num">.env.local</code> and restart.
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-[var(--fg)]">{s.label}</span>
        <span className="num text-[var(--fg-muted)]">
          {s.used ?? "?"} / {s.limit ?? "?"} {s.unit} {s.source === "propline" ? "today" : "this month"}
          {s.resetsAt ? ` · resets ${s.source === "propline" ? clock(s.resetsAt) : `${utcDate(s.resetsAt)} UTC`}` : ""}
        </span>
      </div>
      <div className="text-[var(--fg-muted)]">{s.books.length ? s.books.map(bookLabel).join(", ") : "No books read yet"}</div>
      {s.leagues.length ? (
        <ul className="num space-y-0.5 text-[var(--fg-muted)]">
          {s.leagues.map((l) => (
            <li key={l.league}>
              {l.league}: {l.props} player props, read {now ? ago(ageSeconds(l.fetchedAt, now)) : "—"} ({clock(l.fetchedAt)})
              {now && l.oldestAt && l.oldestAt !== l.fetchedAt ? `, the oldest ${ago(ageSeconds(l.oldestAt, now))}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="text-[var(--fg-dim)]">
        {s.nextAt
          ? `Next automatic read: ${clock(s.nextAt)}${s.source === "propline" ? "" : ", if the desk is open or checking games that start soon"}.`
          : (standingBy ?? `No automatic read planned: no games in the next 12 hours, or ${s.source === "propline" ? "today's requests are" : "today's share of the month is"} used.`)}{" "}
        {PLAN[s.source]}
      </div>
      {s.error ? <div className="text-[var(--fg)]">Last try failed: {s.error.message}</div> : null}
    </div>
  );
}

/** Settings card: the extra books' sources, what they've used and "Read now". */
export function ExtraBooksCard({ now }: { now: number }) {
  const { health, busy, readNow } = useExtraBooks();
  const [msg, setMsg] = useState<string | null>(null);
  const configured = (health?.sources ?? []).filter((s) => s.configured);
  const newest = newestExtraRead(health);
  const age = now ? ageSeconds(newest, now) : null;
  const failed = configured.some((s) => s.error);
  const propLine = health?.sources.find((s) => s.source === "propline");
  const answers = propLine?.configured && !propLine.error && propLine.leagues.length > 0;
  const standingBy = (s: ExtraSourceHealth) => (answers || s.standingBy ? STANDING_BY[s.source] : undefined);

  async function onRead() {
    setMsg(null);
    const before = new Map((health?.sources ?? []).flatMap((s) => s.leagues.map((l) => [`${s.source}|${l.league}`, l.fetchedAt] as const)));
    const next = await readNow();
    if (!next) {
      setMsg("Couldn't reach the desk's server.");
      return;
    }
    const read = next.sources.flatMap((s) =>
      s.leagues.filter((l) => before.get(`${s.source}|${l.league}`) !== l.fetchedAt).map((l) => `${s.label} ${l.league}`),
    );
    const errors = next.sources.filter((s) => s.configured && s.error).map((s) => s.error!.message);
    setMsg(
      read.length
        ? `Read ${read.join(", ")}.`
        : errors.length
          ? errors.join(" ")
          : "Nothing to read: every league with games in the next 12 hours was just read.",
    );
  }

  return (
    <Card>
      <CardHeader className="flex items-center justify-between card-title">
        <span>Data: extra books</span>
        <StatusPill
          state={!health ? "unknown" : configured.length === 0 || failed ? "warn" : age == null ? "unknown" : age <= 30 * 60 ? "fresh" : age <= 3 * 3600 ? "aging" : "stale"}
          label={!health ? "Checking" : configured.length === 0 ? "No keys" : newest ? `Read ${ago(age)}` : "Not read yet"}
        />
      </CardHeader>
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-[var(--fg-muted)]">
          Sportsbooks for the same PrizePicks lines. PropLine has ten US books and exchanges, with PrizePicks&apos; whole board from the same minute.
          When it doesn&apos;t answer, ParlayAPI fills in with the same for the NBA, NFL and NHL, and SportsGameOdds (six US books) and OddsPapi
          (Pinnacle, the sharpest) do the rest. They set the price of every line they cover, and join the venues on loaded boards, weighted by the
          venue weights above. A price at another number is moved to PrizePicks&apos;, and one counts for 30 minutes to 3 hours after it was last
          seen, less as the game nears. Reads are paced so the free allowances last; all four plans stop at their limit and never charge.
        </p>
        {health ? (
          <div className="space-y-3">
            {health.sources.map((s) => (
              <SourceBlock key={s.source} s={s} now={now} standingBy={standingBy(s)} />
            ))}
          </div>
        ) : (
          <div className="text-[var(--fg-dim)]">Loading…</div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" disabled={busy || configured.length === 0} onClick={onRead}>
            <RefreshCw size={12} className={busy ? "animate-spin" : undefined} />
            {busy ? "Reading…" : "Read now"}
          </Button>
          <span className="text-[var(--fg-dim)]">Uses a few of the free reads above.</span>
        </div>
        {msg ? <div role="status" className="text-[var(--fg-muted)]">{msg}</div> : null}
      </CardBody>
    </Card>
  );
}
