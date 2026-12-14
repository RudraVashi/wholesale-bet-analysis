"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * localStorage-backed state shared across components in the same tab and
 * across tabs. Values are parsed once per raw string so snapshots stay stable.
 */

const EVENT = "desk-store";
const parsedCache = new Map<string, { raw: string | null; value: unknown }>();
const writeListeners = new Set<(key: string) => void>();

/** Hears every write made through useStored (device sync uses this to send edits). */
export function onStoredWrite(fn: (key: string) => void): () => void {
  writeListeners.add(fn);
  return () => {
    writeListeners.delete(fn);
  };
}

/** Replaces a stored value without counting as an edit here (used when another device's copy arrives). */
export function replaceStored(key: string, value: unknown) {
  if (value == null) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(EVENT));
}

/** Writes a stored value as an edit made here, so device sync sends it on like any change. */
export function writeStored(key: string, value: unknown) {
  replaceStored(key, value);
  writeListeners.forEach((fn) => fn(key));
}

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  const hit = parsedCache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: T = fallback;
  if (raw != null) {
    try {
      value = JSON.parse(raw) as T;
    } catch {
      value = fallback;
    }
  }
  parsedCache.set(key, { raw, value });
  return value;
}

function subscribe(callback: () => void) {
  const onStorage = () => callback();
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onStorage);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onStorage);
  };
}

export function useStored<T>(key: string, fallback: T) {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, fallback),
    () => fallback,
  );
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prev = read(key, fallback);
      const resolved = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      // Nothing changed: no write, so nothing to sync.
      if (Object.is(resolved, prev)) return;
      window.localStorage.setItem(key, JSON.stringify(resolved));
      window.dispatchEvent(new Event(EVENT));
      writeListeners.forEach((fn) => fn(key));
    },
    [key, fallback],
  );

  return [value, set, hydrated] as const;
}
