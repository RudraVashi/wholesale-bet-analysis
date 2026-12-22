import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AnalystError, analystStatus, runAnalyst } from "@/lib/server/analyst";
import { isSameOrigin } from "@/lib/server/same-origin";

const NO_STORE = { "Cache-Control": "no-store" };

/** Whether the analyst is on, today's run count and the last analysis. Free. */
export async function GET() {
  return NextResponse.json(await analystStatus(), { headers: NO_STORE });
}

const Candidate = z.object({
  key: z.string().max(300),
  propKey: z.string().max(300),
  league: z.string().max(20),
  player: z.string().max(80),
  // In tennis these are the two players.
  team: z.string().max(80).nullable(),
  opponent: z.string().max(80).nullable(),
  stat: z.string().max(60),
  line: z.number().finite(),
  side: z.enum(["over", "under"]),
  startsAt: z.string().max(40).nullable(),
  gameKey: z.string().max(300),
  fair: z.number().min(0).max(1),
  counted: z.number().min(0).max(1).optional(),
  se: z.number().min(0).max(5).optional(),
  basis: z.enum(["books", "sheet"]).optional(),
  number: z.number().finite().nullable().optional(),
  moved: z.boolean().optional(),
  opened: z
    .object({ from: z.number().finite(), to: z.number().finite(), over: z.number().min(0).max(1), now: z.number().min(0).max(1) })
    .nullable()
    .optional(),
  lineAsOf: z.string().max(40).nullable().optional(),
  was: z.number().min(0).max(1).nullable().optional(),
  books: z.array(z.string().max(40)).max(30),
  pricesAsOf: z.string().max(40).nullable(),
  source: z.enum(["board", "cheatsheet"]),
  rowId: z.string().max(300).nullable(),
  adjusted: z.boolean().nullable(),
});

const Body = z.object({
  candidates: z.array(Candidate).max(60),
  breakEven: z.number().min(0.3).max(0.9),
  pairPayout: z.number().min(1).max(10),
});

/** Runs one analysis: billed to the Claude API account in .env.local. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: { code: "bad_body", message: "Send candidates, breakEven and pairPayout" } }, { status: 400 });
  }
  try {
    const result = await runAnalyst(body.data.candidates, { breakEven: body.data.breakEven, pairPayout: body.data.pairPayout });
    return NextResponse.json({ result }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof AnalystError) {
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers: NO_STORE });
    }
    return NextResponse.json({ error: { code: "failed", message: "The analysis failed" } }, { status: 500, headers: NO_STORE });
  }
}
