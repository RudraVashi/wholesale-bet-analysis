import { decimalToAmerican } from "@/lib/pricing/odds";

const TZ = "America/Chicago";

export function pct(p: number | null | undefined, digits = 1): string {
  if (p == null || !Number.isFinite(p)) return "—";
  return `${(p * 100).toFixed(digits)}%`;
}

/** Signed percentage, e.g. +4.2% / −1.0%. */
export function signedPct(x: number | null | undefined, digits = 1): string {
  if (x == null || !Number.isFinite(x)) return "—";
  const v = (x * 100).toFixed(digits);
  return x > 0 ? `+${v}%` : x < 0 ? `−${v.replace("-", "")}%` : `${v}%`;
}

/** Probability points, e.g. +3.1 pts. */
export function pts(x: number | null | undefined, digits = 1): string {
  if (x == null || !Number.isFinite(x)) return "—";
  const v = Math.abs(x * 100).toFixed(digits);
  return `${x > 0 ? "+" : x < 0 ? "−" : ""}${v}`;
}

export function american(a: number | null | undefined): string {
  if (a == null || !Number.isFinite(a)) return "—";
  return a > 0 ? `+${a}` : `${a}`.replace("-", "−");
}

export function americanFromDecimal(d: number | null | undefined): string {
  if (d == null || !Number.isFinite(d) || d <= 1) return "—";
  return american(decimalToAmerican(d));
}

export function money(x: number | null | undefined, digits = 2): string {
  if (x == null || !Number.isFinite(x)) return "—";
  const s = Math.abs(x).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${x < 0 ? "−" : ""}$${s}`;
}

export function signedMoney(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "—";
  return x > 0 ? `+${money(x)}` : money(x);
}

export function startTime(iso: string | null | undefined): string {
  if (!iso) return "Time unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Time unknown";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

/** "6:10 PM" in the desk time zone. */
export function timeOfDay(iso: string | null | undefined): string {
  if (!iso) return "Time unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Time unknown";
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d);
}

/** "6:10 PM", with the day in front when that isn't today: "Wed 6:10 PM". */
export const atTime = (iso: string | null | undefined, now: number): string => (dayKey(iso) === dayKey(new Date(now).toISOString()) ? timeOfDay(iso) : startTime(iso));

/** A time that keeps its AM or PM on the same line. */
export const unbroken = (time: string): string => time.replace(/\s(?=[AP]M\b)/g, "\u00a0");

export function clock(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(d);
}

/** Compact desk timestamp, e.g. "Dec 10 10:28 PM". */
export function stamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

/** Desk calendar day, "YYYY-MM-DD", in the desk time zone. */
export function dayKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** "Fri, Dec 11" in the desk time zone. */
export function dayLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(d);
}

const ET_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** The US Eastern date of a start time (YYYY-MM-DD): the game day it belongs to. */
export function gameDay(iso: string): string {
  return ET_DAY.format(new Date(iso));
}

/** Game days from one start time to a later one: 1 is the next day, whatever the hours between. */
export const gameDaysBetween = (from: string, to: string): number => Math.round((Date.parse(gameDay(to)) - Date.parse(gameDay(from))) / 86_400_000);

/** The hour a time falls in, in the desk's time zone: 0 to 23. */
export const hourOf = (iso: string): number => Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(iso)));

/** "Dec 13": the game day of a past game, by the desk time zone. */
export function monthDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(d);
}

/** Calendar date in UTC (the API's monthly reset is midnight UTC). */
export function utcDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(d);
}

export function ageSeconds(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 1000)) : null;
}

export function ago(seconds: number | null): string {
  if (seconds == null) return "unknown";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function until(iso: string | null | undefined, now: number): string {
  if (!iso) return "—";
  const s = Math.round((Date.parse(iso) - now) / 1000);
  if (!Number.isFinite(s)) return "—";
  if (s <= 0) return "now";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

export type Freshness = "fresh" | "aging" | "stale" | "unknown";

/** PrizePicks treats a line as current when a board read confirmed it within 30 minutes. */
export function lineFreshness(seconds: number | null): Freshness {
  if (seconds == null) return "unknown";
  if (seconds <= 10 * 60) return "fresh";
  if (seconds <= 30 * 60) return "aging";
  return "stale";
}

/** "NBA, NHL and NFL". */
export const andList = (xs: string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
