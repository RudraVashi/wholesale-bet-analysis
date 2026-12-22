import "server-only";
import { randomInt } from "node:crypto";
import { alertsDue, newTopic, TEST_ALERT, type Alert, type AlertInput, type AlertStatus, type SentAlert } from "@/lib/alerts";
import { APPS } from "@/lib/apps";
import { readJson, writeJson } from "@/lib/server/cache";
import { gameDay } from "@/lib/track";

/**
 * Sends alerts to your phone through ntfy.sh (see lib/alerts). Free: 250 a day, no account. The name they go
 * to is made here and kept with the desk's own files; the check before games calls sendAlerts after each look,
 * and two desks sharing a folder take turns looking, so nothing is sent twice.
 */

const SERVER = "https://ntfy.sh/";
const SETTING = "alerts-setting";
const LOG = "alerts-sent";
const TIMEOUT_MS = 15_000;

interface Setting {
  on: boolean;
  topic: string | null;
}
interface Log {
  day: string;
  sent: SentAlert[];
  failed: AlertStatus["failed"];
}

const readSetting = async (): Promise<Setting> => (await readJson<Setting>(SETTING)) ?? { on: false, topic: null };

/** Today's log: each day starts with none sent. */
async function readLog(now: number): Promise<Log> {
  const log = await readJson<Log>(LOG);
  const day = gameDay(new Date(now).toISOString());
  return log?.day === day ? log : { day, sent: [], failed: null };
}

/** Sends one. What goes wrong is said without the name it was for, which is what keeps it private. */
async function publish(topic: string, { title, message, url, app }: Pick<Alert, "title" | "message" | "app"> & { url?: string | null }): Promise<void> {
  let res: Response;
  try {
    res = await fetch(SERVER, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, title, message, priority: 4, ...(url ? { click: url, actions: [{ action: "view", label: app ? `Open ${APPS[app].name}` : "Open in PrizePicks", url }] } : {}) }),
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

/** Sends what a look found that's worth playing. One that doesn't go through is tried again at the next look, if it's still there. */
export async function sendAlerts(input: Omit<AlertInput, "sent">): Promise<void> {
  const { on, topic } = await readSetting();
  if (!on || !topic) return;
  const { now } = input;
  const log = await readLog(now);
  for (const a of alertsDue({ ...input, sent: log.sent })) {
    const at = new Date(now).toISOString();
    try {
      await publish(topic, a);
      log.sent.push({ kind: a.kind, key: a.key, title: a.title, who: a.who, ...(a.app ? { app: a.app } : {}), at });
      log.failed = null;
    } catch (err) {
      log.failed = { at, why: why(err) };
    }
    await writeJson(LOG, log);
    if (log.failed) return;
  }
}
