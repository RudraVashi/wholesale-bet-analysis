"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status";
import { startTime, stamp } from "@/lib/format";
import { everyWords } from "@/lib/plain";
import { MAX_CREDITS, PAGE_LINES, type PregameStatus } from "@/lib/pregame";

/** How the check before games stands (free to ask), and the credits a day it may use. */
function usePregame() {
  const [status, setStatus] = useState<PregameStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const ask = useCallback(async (init?: RequestInit) => {
    try {
      const res = await fetch("/api/pregame", { cache: "no-store", ...init });
      setFailed(!res.ok);
      if (res.ok) setStatus((await res.json()) as PregameStatus);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void ask();
    const t = setInterval(() => void ask(), 60_000);
    return () => clearInterval(t);
  }, [ask]);
  const setCap = (cap: number) => ask({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cap }) });
  return { status, failed, setCap };
}

function pill(s: PregameStatus | null): React.ComponentProps<typeof StatusPill> {
  if (!s) return { state: "unknown", label: "Checking" };
  if (s.off) return { state: "warn", label: s.off === "no_books" ? "Needs sportsbooks" : "Off" };
  if (s.active) return { state: "fresh", label: "Checking now" };
  return { state: "unknown", label: s.opensAt ? `Starts ${startTime(s.opensAt)}` : "No games listed" };
}

const credits = (n: number) => `${n} credit${n === 1 ? "" : "s"}`;

/** Settings card: the check the desk makes by itself before games. In both views, since it spends credits without a button. */
export function PregameCard() {
  const { status: s, failed, setCap } = usePregame();
  const t = s?.today;
  const r = s?.record;
  return (
    <Card id="evening" className="scroll-mt-20">
      <CardHeader className="flex items-center justify-between card-title">
        <span>The check before games</span>
        <StatusPill {...pill(s)} />
      </CardHeader>
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-[var(--fg-muted)]">
          {s?.every != null && Date.parse(s.opensAt ?? "") > Date.now() ? `The desk is looking at every pick it knows ${everyWords(s.every)}, with no page open, and ` : "The desk looks at every pick it knows with no page open, "}
          more often from an hour and a half before each game. That&apos;s when good ones turn up the fastest: sportsbooks&apos; prices move first, and
          PrizePicks&apos; numbers follow. It goes through PrizePicks&apos; whole board, which costs no credits. What it finds is at the top of the{" "}
          <span className="only-simple">Picks page</span>
          <span className="only-analysis">Board</span> and in Good picks. The PC has to be on, with the desk running.
        </p>
        {s?.off ? (
          <p className="text-[var(--fg)]">
            {s.off === "no_books" ? (
              <>It has no sportsbook prices to judge picks by. The README&apos;s Extra books part says how to get a free key.</>
            ) : (
              <>
                It&apos;s switched off on the PC, by <code className="num">DESK_PREGAME</code> in <code className="num">.env.local</code>.
              </>
            )}
          </p>
        ) : null}
        <label className="block text-[var(--fg-muted)]">
          PrizePicks credits it may use a day
          <Select className="mt-1 h-8 max-w-64" value={s?.cap ?? ""} disabled={!s || s.off != null} onChange={(e) => void setCap(Number(e.target.value))}>
            {s ? null : <option value="">…</option>}
            {Array.from({ length: MAX_CREDITS + 1 }, (_, n) => (
              <option key={n} value={n}>
                {n === 0 ? "None, only free picks" : `Up to ${credits(n)}`}
              </option>
            ))}
          </Select>
          <span className="mt-1 block text-[12px] text-[var(--fg-dim)]">
            {s?.left != null ? `${s.left} left this month. ` : ""}
            {s?.board?.whole
              ? "None are needed now: every normal number comes free with the sportsbooks' prices. When neither PropLine nor ParlayAPI answers, the board leaves out"
              : "The whole board leaves out"}{" "}
            whole numbers, like 8 where the sportsbooks have 8.5. Credits are for those: each shows the desk up to {PAGE_LINES} picks of one stat, and one is kept to
            make sure an entry&apos;s numbers still hold. They cost no money: the free plan gives 100 a month and stops there.
          </span>
        </label>
        {t ? (
          <div className="num space-y-0.5 text-[var(--fg-muted)]">
            <div>
              Today: {t.looks} look{t.looks === 1 ? "" : "s"}, last {stamp(t.lookedAt)}. Up to {t.checked} picks judged at once, {credits(t.spent)} used
              {t.entry ? `, first entry found ${stamp(t.entry.at)}` : ", no entry found"}.
            </div>
            {s?.board ? (
              <div>
                {stamp(s.board.at)}: PrizePicks&apos; whole board, {s.board.lines.toLocaleString()} picks for games still to start
              </div>
            ) : null}
            {t.pages.map((p) => (
              <div key={p.at}>
                {stamp(p.at)}: {p.lines} {p.league} picks on {p.stat}, {p.found} good
              </div>
            ))}
            {t.reread ? (
              <div>
                {stamp(t.reread.at)}: read {t.reread.asked} number{t.reread.asked === 1 ? "" : "s"} again, {t.reread.stood} still the same
              </div>
            ) : null}
          </div>
        ) : null}
        {r && r.nights > 0 ? (
          <div className="num text-[var(--fg-muted)]">
            So far: {r.nights} day{r.nights === 1 ? "" : "s"} checked, {r.entries} with an entry.{" "}
            {r.picks.graded ? `Good picks: ${r.picks.hits} of ${r.picks.graded} hit, ${r.picks.expected.toFixed(1)} expected. ` : ""}
            {r.scored ? `Entries: ${r.hit} of ${r.scored} hit in full. ` : ""}
          </div>
        ) : null}
        {failed ? <div className="text-[var(--fg)]">Couldn&apos;t reach the desk&apos;s server.</div> : null}
      </CardBody>
    </Card>
  );
}
