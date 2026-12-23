import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AlertInput } from "@/lib/alerts";
import type { PickCandidate } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

/** Sends alerts to a pretend ntfy, and reads the slip and settings of a pretend desk whose folder this one shares, for alerts.test.ts. Nothing leaves the PC. */

const NOW = Date.parse("2026-12-22T23:30:00Z");
const START = "2026-12-23T00:10:00.000Z";

const asked: Record<string, unknown>[] = [];
let down = false;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  if (String(url) !== "https://ntfy.sh/") throw new Error("somewhere else");
  asked.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
  return down ? new Response("{}", { status: 429 }) : Response.json({ id: "x" });
}) as typeof fetch;

const cand = (player: string, id: string): PickCandidate =>
  ({ key: player, propKey: player, rowId: `pp_${id}`, player, league: "NBA", team: player, opponent: "OPP", stat: "Points", line: 20.5, side: "over", fair: 0.61, counted: 0.61, books: ["a", "b", "c", "d"], basis: "books", startsAt: START, gameKey: player, pricesAsOf: new Date(NOW).toISOString(), lineAsOf: new Date(NOW).toISOString(), adjusted: null, source: "cheatsheet" }) as PickCandidate;

async function main() {
  const dir = await mkdtemp(path.join(tmpdir(), "desk-alerts-"));
  process.env.DESK_SHARED_DIR = dir;
  try {
    const { alertStatus, renewTopic, sendAlerts, sendResults, sendTest, setAlerts } = await import("@/lib/server/alerts");
    const look = async (now = NOW) => {
      const before = asked.length;
      const input: Omit<AlertInput, "sent"> = { candidates: [cand("Ann", "1"), cand("Bob", "2")], judged: [], discounts: [], apps: [], opts: { payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 }, settled: () => true, now };
      await sendAlerts(input);
      return asked.length - before;
    };
    const out: Record<string, unknown> = { whileOff: await look() };
    await setAlerts(true);
    const { topic } = await alertStatus(NOW);
    out.topic = topic;
    await sendTest(NOW);
    out.test = asked.at(-1);
    down = true;
    out.failedAt = await look();
    const bad = await alertStatus(NOW);
    Object.assign(out, { sentAfterFailure: bad.sent.length, said: `${bad.failed?.why} ${await sendTest(NOW)}` });
    down = false;
    await look();
    out.real = asked.at(-1);
    const good = await alertStatus(NOW);
    Object.assign(out, { sentThen: good.sent.length, failedThen: good.failed, askedAgain: await look(), nextDay: (await alertStatus(NOW + 86_400_000)).sent.length });
    await setAlerts(false);
    await setAlerts(true);
    out.sameTopic = (await alertStatus(NOW)).topic === topic;
    await renewTopic();
    out.newTopic = (await alertStatus(NOW)).topic !== topic;

    const { syncedPicks } = await import("@/lib/server/shown");
    const { syncedApps } = await import("@/lib/server/sync-store");
    const { against } = await import("@/lib/shown");
    const pick = { league: "NBA", player: "Ann Pretend", stat: "Points", line: 20.5, side: "under" as const, startsAt: START };
    const save = (key: string, value: unknown) => writeFile(path.join(dir, `sync-${key}.json`), JSON.stringify({ rev: 1, value, updatedAt: START }));
    const goesAgainst = async () => against({ ...pick, side: "over" }, await syncedPicks());
    out.beforeSlip = await goesAgainst();
    await save("desk.slip.v1", [pick]);
    await save("desk.settings.v1", { apps: ["underdog"] });
    Object.assign(out, { otherSlip: await goesAgainst(), otherApps: (await syncedApps()).includes("sleeper") });

    // An entry saved on the other desk, once its games are over.
    const leg = (player: string) => ({ label: player, fair: 0.6, result: "open", prop: { ...pick, player, team: null, opponent: null } });
    await save("desk.ledger.v1", [{ id: "e1", placedAt: new Date(NOW).toISOString(), kind: "pickem", venue: "prizepicks", label: "", stake: 5, entryKey: "power-2", legs: [leg("Ann"), leg("Bob")], result: "open" }]);
    let looked = 0;
    const results = async (hours: number) => {
      const before = asked.length;
      await sendResults(NOW + hours * 3600_000, async (reqs) => {
        looked += 1;
        return reqs.map((r) => ({ id: r.id, result: "hit", actual: 9, note: "", retry: false }));
      });
      return asked.length - before;
    };
    out.duringGames = [await results(2), looked];
    down = true;
    await results(4);
    down = false;
    out.finished = [await results(4.1), await results(4.2), looked];
    out.finishedSaid = asked.at(-1);
    out.pastMidnight = await results(6);
    out.countsToday = (await alertStatus(NOW + 4.2 * 3600_000)).sent.filter((s) => s.kind === "result").length;
    console.log(JSON.stringify(out));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
void main();
