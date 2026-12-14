import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/server/same-origin";
import { readSynced, saveSynced } from "@/lib/server/sync-store";
import { isSyncKey } from "@/lib/sync";

/** Your slip, bets, Pick of the Day record, combo and settings, shared by every device that opens the desk. */
export async function GET() {
  return NextResponse.json({ items: await readSynced() }, { headers: { "Cache-Control": "no-store" } });
}

const MAX_BYTES = 4 * 1024 * 1024;

export async function PUT(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: { code: "forbidden", message: "Same-origin requests only" } }, { status: 403 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return NextResponse.json({ error: { code: "too_large", message: "Too large to sync" } }, { status: 413 });
  let body: { key?: unknown; value?: unknown; baseRev?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: { code: "bad_body", message: "Send JSON" } }, { status: 400 });
  }
  if (typeof body.key !== "string" || !isSyncKey(body.key)) {
    return NextResponse.json({ error: { code: "bad_key", message: "Not a synced item" } }, { status: 400 });
  }
  const baseRev = typeof body.baseRev === "number" && Number.isInteger(body.baseRev) ? body.baseRev : null;
  return NextResponse.json(await saveSynced(body.key, body.value ?? null, baseRev));
}
