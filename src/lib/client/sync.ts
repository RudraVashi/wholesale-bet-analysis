"use client";

import { useEffect, useSyncExternalStore } from "react";
import { onStoredWrite, replaceStored } from "@/lib/client/store";
import { SYNC_KEYS, isSyncKey, resolveConflict, type PutResult, type SyncItem, type SyncKey } from "@/lib/sync";

/**
 * Device sync, client half. Every synced item remembers the server version it
 * last matched and whether it has been edited here since. Edits go up half a
 * second after they're made; other devices' edits come down when the page
 * opens, regains focus, and every 30 seconds while it's on screen.
 */

export type SyncState = "off" | "syncing" | "synced" | "offline";

const META_KEY = "desk.sync.v1";
const PUSH_DELAY_MS = 500;
const POLL_MS = 30_000;

type Meta = Partial<Record<SyncKey, { rev: number | null; dirty: boolean }>>;

let state: SyncState = "syncing";
const stateListeners = new Set<() => void>();
const setState = (s: SyncState) => {
  if (s === state) return;
  state = s;
  stateListeners.forEach((fn) => fn());
};

function loadMeta(): Meta {
  try {
    return JSON.parse(window.localStorage.getItem(META_KEY) ?? "{}") as Meta;
  } catch {
    return {};
  }
}
function saveMeta(m: Meta) {
  window.localStorage.setItem(META_KEY, JSON.stringify(m));
}
function readLocal(key: SyncKey): { has: boolean; value: unknown } {
  const raw = window.localStorage.getItem(key);
  if (raw == null) return { has: false, value: null };
  try {
    return { has: true, value: JSON.parse(raw) };
  } catch {
    return { has: false, value: null };
  }
}

const edits = new Map<SyncKey, number>();
const timers = new Map<SyncKey, ReturnType<typeof setTimeout>>();
const pushing = new Map<SyncKey, Promise<void>>();

async function putItem(key: SyncKey, value: unknown, baseRev: number | null, keepalive = false): Promise<PutResult> {
  const res = await fetch("/api/sync", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value, baseRev }),
    keepalive,
  });
  if (!res.ok) throw new Error(`sync ${res.status}`);
  return (await res.json()) as PutResult;
}

/** Sends this device's copy; on a clash, merges with the server's and sends again. */
async function push(key: SyncKey, keepalive = false): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const meta = loadMeta();
    const base = meta[key]?.rev ?? null;
    const seq = edits.get(key) ?? 0;
    const local = readLocal(key);
    const result = await putItem(key, local.value, base, keepalive);
    const now = loadMeta();
    if (result.ok) {
      now[key] = { rev: result.rev, dirty: (edits.get(key) ?? 0) !== seq };
      saveMeta(now);
      return;
    }
    // Someone else saved first: merge, keep their version number, and try again if ours adds anything.
    const merged = resolveConflict(key, result.current.value, local.value, base != null);
    if ((edits.get(key) ?? 0) === seq) replaceStored(key, merged);
    const same = JSON.stringify(merged) === JSON.stringify(result.current.value);
    now[key] = { rev: result.current.rev, dirty: !same };
    saveMeta(now);
    if (same) return;
  }
}

function queuePush(key: SyncKey, delay = PUSH_DELAY_MS) {
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      const run = (pushing.get(key) ?? Promise.resolve())
        .then(() => push(key))
        .then(
          () => setState("synced"),
          () => setState("offline"),
        );
      pushing.set(key, run);
    }, delay),
  );
}

function noteEdit(key: string) {
  if (!isSyncKey(key)) return;
  edits.set(key, (edits.get(key) ?? 0) + 1);
  const meta = loadMeta();
  meta[key] = { rev: meta[key]?.rev ?? null, dirty: true };
  saveMeta(meta);
  queuePush(key);
}

let inFlight: Promise<void> | null = null;

/** Brings this device level with the server: sends local edits, takes newer copies. */
export function syncNow(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    setState(state === "synced" ? "synced" : "syncing");
    try {
      const res = await fetch("/api/sync", { cache: "no-store" });
      if (!res.ok) throw new Error(`sync ${res.status}`);
      const { items } = (await res.json()) as { items: Partial<Record<SyncKey, SyncItem>> };
      for (const key of SYNC_KEYS) {
        const meta = loadMeta();
        const m = meta[key];
        const server = items[key];
        if (timers.has(key)) continue; // an edit is about to go up
        if (m?.dirty || (!m && readLocal(key).has)) {
          await (pushing.get(key) ?? Promise.resolve());
          await push(key);
        } else if (server && server.rev !== m?.rev) {
          replaceStored(key, server.value);
          meta[key] = { rev: server.rev, dirty: false };
          saveMeta(meta);
        }
      }
      setState("synced");
    } catch {
      setState("offline");
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Sends anything waiting right away (the page is being hidden or closed). */
function flush() {
  for (const [key, t] of timers) {
    clearTimeout(t);
    timers.delete(key);
    void push(key, true).catch(() => setState("offline"));
  }
}

let started = 0;

function start(): () => void {
  started += 1;
  if (started > 1) return () => (started -= 1);
  const offWrite = onStoredWrite(noteEdit);
  const onVisible = () => {
    if (document.visibilityState === "visible") void syncNow();
    else flush();
  };
  const onFocus = () => void syncNow();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onFocus);
  window.addEventListener("online", onFocus);
  window.addEventListener("pagehide", flush);
  const poll = setInterval(() => {
    if (document.visibilityState === "visible") void syncNow();
  }, POLL_MS);
  void syncNow();
  return () => {
    started -= 1;
    offWrite();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("online", onFocus);
    window.removeEventListener("pagehide", flush);
    clearInterval(poll);
  };
}

/** Starts device sync (once, from the app shell) and reports how it's going. */
export function useDeviceSync(enabled = true): { state: SyncState } {
  useEffect(() => (enabled ? start() : undefined), [enabled]);
  const s = useSyncExternalStore(
    (fn) => {
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
    () => state,
    () => "off" as SyncState,
  );
  return { state: s };
}
