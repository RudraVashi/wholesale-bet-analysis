import { NextResponse } from "next/server";
import { scorebookStatus } from "@/lib/scorebook-status";
import { scoredDays } from "@/lib/server/scorebook";

/** The newest nights the pages add up. */
const NIGHTS = 120;

/** How every line, the locked rules and the ideas next to them are doing, and what the desk found when it last checked itself. Free. */
export async function GET() {
  return NextResponse.json(scorebookStatus(await scoredDays(NIGHTS)), { headers: { "Cache-Control": "no-store" } });
}
