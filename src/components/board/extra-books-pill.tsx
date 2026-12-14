"use client";

import { StatusPill } from "@/components/ui/status";
import { newestExtraRead } from "@/lib/extra-books";
import { ago, ageSeconds, clock, type Freshness } from "@/lib/format";
import type { ExtraBooksHealth } from "@/lib/types";
import { bookLabel } from "@/lib/types";

/** Extra-book reads count for 30 minutes to 3 hours, less as the game nears. */
function extraFreshness(seconds: number | null): Freshness {
  if (seconds == null) return "unknown";
  if (seconds <= 30 * 60) return "fresh";
  if (seconds <= 3 * 3600) return "aging";
  return "stale";
}

/** How many extra books are in the prices and when they were read. Hidden when no key is set. */
export function ExtraBooksPill({ health, now }: { health: ExtraBooksHealth | null | undefined; now: number }) {
  const sources = (health?.sources ?? []).filter((s) => s.configured);
  if (!health || sources.length === 0) return null;
  const newest = newestExtraRead(health);
  const age = now ? ageSeconds(newest, now) : null;
  const books = [...new Set(sources.flatMap((s) => s.books))];
  const failed = sources.filter((s) => s.error);
  const title = [
    ...sources.map(
      (s) =>
        `${s.label}${s.books.length ? ` (${s.books.map(bookLabel).join(", ")})` : ""}: ${s.fetchedAt ? `read ${clock(s.fetchedAt)}` : "not read yet"}` +
        (s.used != null && s.limit != null ? `, ${s.used} of ${s.limit} ${s.unit} used this month` : "") +
        (s.error ? `. Last try failed: ${s.error.message}` : ""),
    ),
    "Extra-book prices count for 30 minutes to 3 hours after they're read, less as the game gets closer.",
  ].join("\n");
  const label = health.refreshing
    ? "Reading extra books…"
    : newest
      ? `+${books.length} books ${ago(age)}`
      : failed.length
        ? "Extra books unavailable"
        : "Extra books not read yet";
  return <StatusPill state={failed.length && !newest ? "warn" : extraFreshness(age)} label={label} title={title} />;
}
