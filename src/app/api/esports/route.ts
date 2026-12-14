import { NextRequest, NextResponse } from "next/server";
import { readEsports, refreshEsports } from "@/lib/server/esports";
import { isSameOrigin } from "@/lib/server/same-origin";

/** GET returns the tracked esports lines and never spends credits. */
export async function GET() {
  return NextResponse.json(await readEsports(), { headers: { "Cache-Control": "no-store" } });
}

/** POST reads PrizePicks again: 1 credit per esports league with lines. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { reserve?: number; force?: boolean };
  const reserve = Number.isFinite(body.reserve) ? Math.max(0, Number(body.reserve)) : 10;
  return NextResponse.json(await refreshEsports({ reserve, force: body.force === true }));
}
