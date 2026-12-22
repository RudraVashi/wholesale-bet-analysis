import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { gradePicks } from "@/lib/server/grade";
import { isSameOrigin } from "@/lib/server/same-origin";

const NO_STORE = { "Cache-Control": "no-store" };

const Pick = z.object({
  id: z.string().max(400),
  league: z.string().max(20),
  player: z.string().max(80),
  // In tennis these are the two players.
  team: z.string().max(80).nullable(),
  opponent: z.string().max(80).nullable(),
  stat: z.string().max(60),
  line: z.number().finite(),
  side: z.enum(["over", "under"]),
  startsAt: z.string().max(40).nullable(),
});

const Body = z.object({ picks: z.array(Pick).max(60) });

/** Grades Pick of the Day records from ESPN box scores. Free: no PrizePicks credits. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: { code: "bad_body", message: "Send picks to grade" } }, { status: 400 });
  }
  try {
    const outcomes = await gradePicks(body.data.picks);
    return NextResponse.json({ checkedAt: new Date().toISOString(), outcomes }, { headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "grade_failed", message: err instanceof Error ? err.message : "Grading failed" } },
      { status: 502, headers: NO_STORE },
    );
  }
}
