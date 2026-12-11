import { NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";

/** The API's free public cheat sheet, every sport. Keyless: spends no credits. */
export async function GET() {
  return NextResponse.json(await getCheatSheets());
}
