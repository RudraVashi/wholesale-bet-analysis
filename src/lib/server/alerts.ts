import "server-only";
import { randomInt } from "node:crypto";
import { ALERT_HOURS, alertsDue, hourIn, newTopic, TEST_ALERT, type Alert, type AlertInput, type AlertStatus, type SentAlert } from "@/lib/alerts";
import { APPS } from "@/lib/apps";
import { gradableLegs, legGradeId, type LedgerBet } from "@/lib/ledger";
import { alarmDue, checkAlert, type Finding, type Silence } from "@/lib/night-check";
import { resultAlert, resultsDue } from "@/lib/result-alerts";
import { readJson, writeJson } from "@/lib/server/cache";
import { gradePicks } from "@/lib/server/grade";
import { getPayouts } from "@/lib/server/reference";
import { readEachSynced } from "@/lib/server/sync-store";
import { gameDay } from "@/lib/track";

/**
 * Sends alerts to your phone through ntfy.sh (see lib/alerts). Free: 250 a day, no account. The name they go
 * to is made here and kept with the desk's own files; the check before games calls sendAlerts after each look
 * and sendResults every few minutes, and two desks sharing a folder take turns, so nothing is sent twice.
 * It also says when prices stop coming (sendAlarm), and when the desk found a fault in itself (sendCheck).
 */

const SERVER = "https://ntfy.sh/";
const SETTING = "alerts-setting";
const LOG = "alerts-sent";
const TIMEOUT_MS = 15_000;
/** How many results sent before are remembered, past the day's end: a game can end after midnight. */
const KEEP_TOLD = 100;

interface Setting {
  on: boolean;
  topic: string | null;
}
interface Log {
  day: string;
  sent: SentAlert[];
  failed: AlertStatus["failed"];
  told?: string[];
}

const readSetting = async (): Promise<Setting> => (await readJson<Setting>(SETTING)) ?? { on: false, topic: null };

/** Today's log: each day starts with none sent. */
async function readLog(now: number): Promise<Log> {
  const log = await readJson<Log>(LOG);
  const day = gameDay(new Date(now).toISOString());
  return log?.day === day ? log : { day, sent: [], failed: null, told: log?.told };
}

/** Sends one. What goes wrong is said without the name it was for, which is what keeps it private. Something to play is urgent: it's gone within minutes. */
async function publish(topic: string, { title, message, url, app, kind }: Pick<Alert, "title" | "message" | "app"> & Partial<Pick<Alert, "url" | "kind">>): Promise<void> {
  let res: Response;
  try {
    res = await fetch(SERVER, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, title, message, priority: kind === "result" || kind === "check" ? 3 : 4, ...(url ? { click: url, actions: [{ action: "view", label: app ? `Open ${APPS[app].name}` : "Open in PrizePicks", url }] } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(err instanceof Error && err.name === "TimeoutError" ? "ntfy didn't answer" : "couldn't reach ntfy");
  }
  if (res.ok) return;
  throw new Error(res.status === 429 ? "ntfy says it has had enough messages from here for now" : `ntfy turned it down (${res.status})`);
}

const why = (err: unknown) => (err instanceof Error ? err.message : "it couldn't be sent");

export async function alertStatus(now = Date.now()): Promise<AlertStatus> {
  const [{ on, topic }, { sent, failed }] = await Promise.all([readSetting(), readLog(now)]);
  return { on, topic, sent, failed };
}

/** Turns them on or off. The name stays the same, so turning them on again needs nothing on the phone. */
export async function setAlerts(on: boolean): Promise<void> {
  const { topic } = await readSetting();
  await writeJson<Setting>(SETTING, { on, topic: topic ?? (on ? newTopic(randomInt) : null) });
}

/** A new name, for when someone else has the old one. The phone has to subscribe to it. */
export async function renewTopic(): Promise<void> {
  await writeJson<Setting>(SETTING, { ...(await readSetting()), topic: newTopic(randomInt) });
}

/** Sends the test. Says what went wrong, or null. */
export async function sendTest(now = Date.now()): Promise<string | null> {
  const { topic } = await readSetting();
  if (!topic) return "alerts are off";
  try {
    await publish(topic, TEST_ALERT);
  } catch (err) {
    return why(err);
  }
  const log = await readLog(now);
  if (log.failed) await writeJson<Log>(LOG, { ...log, failed: null });
  return null;
}

/** Sends these in order and notes each. One that doesn't go through stops the rest: they're tried again next time. */
async function deliver(topic: string, log: Log, alerts: Alert[], now: number): Promise<void> {
  for (const a of alerts) {
    const at = new Date(now).toISOString();
    try {
      await publish(topic, a);
      log.sent.push({ kind: a.kind, key: a.key, title: a.title, who: a.who, ...(a.app ? { app: a.app } : {}), ...(a.play ? { play: a.play } : {}), at });
      if (a.kind === "result" || a.kind === "check") log.told = [...(log.told ?? []), a.key].slice(-KEEP_TOLD);
      log.failed = null;
    } catch (err) {
      log.failed = { at, why: why(err) };
    }
    await writeJson(LOG, log);
    if (log.failed) return;
  }
}

/** Sends what a look found that's worth playing. One that doesn't go through is tried again at the next look, if it's still there. */
export async function sendAlerts(input: Omit<AlertInput, "sent">): Promise<void> {
  const { on, topic } = await readSetting();
  if (!on || !topic) return;
  const log = await readLog(input.now);
  await deliver(topic, log, alertsDue({ ...input, sent: log.sent }), input.now);
}

/** Whether there's something to say about prices: that they've stopped with a game near, or that they're back. */
export async function alarmWaits(silence: Silence | null, last: ReadonlyMap<string, number>, now: number): Promise<boolean> {
  const [{ on, topic }, { sent }] = await Promise.all([readSetting(), readLog(now)]);
  return on && topic != null && alarmDue(sent, silence, last, now) != null;
}

/** Says it, once. */
export async function sendAlarm(silence: Silence | null, last: ReadonlyMap<string, number>, now: number): Promise<void> {
  const { on, topic } = await readSetting();
  if (!on || !topic) return;
  const log = await readLog(now);
  const due = alarmDue(log.sent, silence, last, now);
  if (due) await deliver(topic, log, [due], now);
}

/** Says what the desk found wrong with itself on a night, once, at an hour it can be read. */
export async function sendCheck(day: string, findings: Finding[], now: number): Promise<void> {
  const { on, topic } = await readSetting();
  const due = checkAlert(day, findings);
  if (!on || !topic || !due || !hourIn(now, ALERT_HOURS)) return;
  const log = await readLog(now);
  if (!log.told?.includes(due.key)) await deliver(topic, log, [due], now);
}

/** Says how the entries you've tapped "I played it" on did, once their games are over: from ESPN's box scores, free. */
export async function sendResults(now: number, grade = gradePicks): Promise<void> {
  const { on, topic } = await readSetting();
  if (!on || !topic) return;
  const log = await readLog(now);
  const bets = (await readEachSynced("desk.ledger.v1")).flatMap((i) => (Array.isArray(i.value) ? (i.value as LedgerBet[]) : []));
  const due = resultsDue(bets, log.told ?? [], now);
  if (!due.length) return;
  const asked = due.flatMap((b) => gradableLegs(b).map(({ index, prop }) => ({ id: legGradeId(b.id, index), ...prop })));
  const [found, payouts] = await Promise.all([grade(asked, now), getPayouts()]);
  const byId = new Map(found.map((o) => [o.id, o]));
  await deliver(topic, log, due.flatMap((b) => resultAlert(b, byId, payouts, now) ?? []), now);
}
