import { NextResponse } from "next/server";
import { scorebookStatus } from "@/lib/scorebook-status";
import { gameDay } from "@/lib/format";
import { logFinding } from "@/lib/night-check";
import { logTrouble } from "@/lib/server/price-log";
import { scoredDays } from "@/lib/server/scorebook";

/** The newest nights the pages add up. */
const NIGHTS = 120;

/** How every line, the locked rules and the ideas next to them are doing, and what the desk found when it last checked itself. Free. */
export async function GET() {
  const status = scorebookStatus(await scoredDays(NIGHTS));
  const trouble = logTrouble();
  if (trouble) status.last = { day: gameDay(trouble.at), done: true, ...status.last, findings: [logFinding(trouble.at), ...(status.last?.findings ?? [])] };
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}
