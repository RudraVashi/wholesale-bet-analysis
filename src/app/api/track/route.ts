import { after, NextRequest, NextResponse } from "next/server";
import { learnedSummary } from "@/lib/learn";
import { extraBooksConfigured } from "@/lib/server/extra-books";
import { learnFromFinished, readLearned } from "@/lib/server/learn";
import { isSameOrigin } from "@/lib/server/same-origin";
import { gradable, gradeWaiting, loadDays } from "@/lib/server/track";
import { analyze, closingLines, filterLines, gameDay, type TrackPayload } from "@/lib/track";

const NO_STORE = { "Cache-Control": "no-store" };
const DAY = 86_400_000;
/** Graded lines sent back for the list. */
const RECENT = 150;

/** The track record: every saved cheat-sheet line, graded, summed up. Free: no PrizePicks credits. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const now = Date.now();
  const range = q.get("range");
  const days = range === "all" ? null : range === "7" ? 7 : 30;
  const since = days == null ? null : gameDay(new Date(now - days * DAY).toISOString());
  const league = q.get("league");
  const books = Number(q.get("books") ?? "1");

  const saved = await loadDays();
  const all = saved.flatMap((d) => Object.values(d.lines));
  const inRange = since ? saved.filter((d) => d.day >= since).flatMap((d) => Object.values(d.lines)) : all;
  const lines = filterLines(inRange, {
    league: league && league !== "all" ? league : null,
    minBooks: Number.isFinite(books) ? Math.max(1, Math.min(3, books)) : 1,
    standardOnly: q.get("std") === "1",
  });
  const recent = closingLines(lines)
    .filter((l) => l.result === "over" || l.result === "under" || l.result === "push")
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt) || a.player.localeCompare(b.player))
    .slice(0, RECENT);

  const body: TrackPayload = {
    firstDay: saved[0]?.day ?? null,
    lastDay: saved[saved.length - 1]?.day ?? null,
    since,
    report: analyze(lines),
    pending: all.filter((l) => gradable(l, now)).length,
    recent,
    leagues: [...new Set(all.map((l) => l.league))].sort(),
    learned: extraBooksConfigured() ? learnedSummary(await readLearned()) : null,
  };
  return NextResponse.json(body, { headers: NO_STORE });
}

/** Grades a batch of lines whose games are over, from ESPN box scores (free). The night's closing prices are read after it answers, when due. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  after(() => learnFromFinished());
  try {
    return NextResponse.json(await gradeWaiting(), { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "grade_failed", message: err instanceof Error ? err.message : "Grading failed" } },
      { status: 502, headers: NO_STORE },
    );
  }
}
