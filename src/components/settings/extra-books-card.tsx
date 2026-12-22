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
  sgo: "SPORTSGAMEODDS_API_KEY",
  oddspapi: "ODDSPAPI_API_KEY",
};

const PLAN: Record<ExtraSourceHealth["source"], string> = {
  sgo: "Free plan: 2,500 objects a month (each game in an answer counts once), prices updated every 10 minutes. Up to a quarter of a day's share goes to last night's finished games, which teach the desk (see Track record).",
  oddspapi: "Free plan: 250 requests a month; one request reads Pinnacle for every league at once, right after PrizePicks' board.",
};

function SourceBlock({ s, now }: { s: ExtraSourceHealth; now: number }) {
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
          {s.used ?? "?"} / {s.limit ?? "?"} {s.unit} this month
          {s.resetsAt ? ` · resets ${utcDate(s.resetsAt)} UTC` : ""}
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
          ? `Next automatic read: ${clock(s.nextAt)}, if the desk is open or checking games that start soon.`
          : "No automatic read planned: no games in the next 12 hours, or today's share of the month is used."}{" "}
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
          : "Nothing to read: every league with games in the next 12 hours was read in the last 10 minutes.",
    );
  }

  return (
    <Card>
      <CardHeader className="flex items-center justify-between text-[16px] font-semibold">
        <span>Data: extra books</span>
        <StatusPill
          state={!health ? "unknown" : configured.length === 0 || failed ? "warn" : age == null ? "unknown" : age <= 30 * 60 ? "fresh" : age <= 3 * 3600 ? "aging" : "stale"}
          label={!health ? "Checking" : configured.length === 0 ? "No keys" : newest ? `Read ${ago(age)}` : "Not read yet"}
        />
      </CardHeader>
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-[var(--fg-muted)]">
          Sportsbooks for the same PrizePicks lines: six US books from SportsGameOdds and Pinnacle (the sharpest book) from OddsPapi. They set the
          price of every cheat-sheet line they cover, and join the venues on loaded boards, weighted by the venue weights above. A price at another
          number is moved to PrizePicks&apos;, and a read counts for 30 minutes to 3 hours, less as the game nears. Each game is read by itself: first when it starts soon and
          PrizePicks&apos; board was just read, then when its prices have run out. Reads are paced so each month&apos;s free allowance lasts; both
          plans stop at their limit and never charge.
        </p>
        {health ? (
          <div className="space-y-3">
            {health.sources.map((s) => (
              <SourceBlock key={s.source} s={s} now={now} />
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
          <span className="text-[var(--fg-dim)]">Spends from the monthly allowances above (a few games&apos; worth).</span>
        </div>
        {msg ? <div role="status" className="text-[var(--fg-muted)]">{msg}</div> : null}
      </CardBody>
    </Card>
  );
}
