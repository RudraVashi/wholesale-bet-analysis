import { NextRequest, NextResponse } from "next/server";
import { UNLOCK_COOKIE, UNLOCK_DAYS, lockOn, noteFailure, noteSuccess, passcode, sameText, unlockToken, waitSeconds } from "@/lib/server/lock";
import { isSameOrigin } from "@/lib/server/same-origin";

/** Checks the passcode and, if right, remembers this device for six months. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ ok: false, message: "Same-origin requests only" }, { status: 403 });
  if (!lockOn()) return NextResponse.json({ ok: true });
  const code = passcode();
  if (!code) {
    return NextResponse.json({ ok: false, message: "No passcode is set on the PC. Add DESK_PASSCODE to .env.local and restart npm run phone." }, { status: 503 });
  }
  const wait = waitSeconds();
  if (wait > 0) return NextResponse.json({ ok: false, wait, message: `Too many wrong tries. Try again in ${wait} seconds.` }, { status: 429 });
  let body: { passcode?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const given = typeof body.passcode === "string" ? body.passcode.trim().slice(0, 100) : "";
  const want = await unlockToken(code);
  if (!sameText(await unlockToken(given), want)) {
    noteFailure();
    return NextResponse.json({ ok: false, message: "That's not the passcode." }, { status: 401 });
  }
  noteSuccess();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(UNLOCK_COOKIE, want, { httpOnly: true, sameSite: "lax", path: "/", maxAge: UNLOCK_DAYS * 24 * 3600 });
  return res;
}
