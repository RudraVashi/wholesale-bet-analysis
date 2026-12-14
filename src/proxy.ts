import { NextResponse, type NextRequest } from "next/server";
import { UNLOCK_COOKIE, lockOn, passcode, sameText, unlockToken } from "@/lib/server/lock";

/**
 * On the phone server (DESK_LOCK=1), every page and API route needs the
 * passcode cookie, so nobody else on the network can read your bets or spend
 * your API credits. Icons and the app manifest stay open so the home-screen
 * icon still works before you unlock.
 */
export async function proxy(req: NextRequest) {
  if (!lockOn()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === "/unlock" || pathname === "/api/unlock") return NextResponse.next();
  const code = passcode();
  const cookie = req.cookies.get(UNLOCK_COOKIE)?.value;
  if (code && cookie && sameText(cookie, await unlockToken(code))) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: { code: "locked", message: "Enter the desk passcode first" } }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/unlock";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon|apple-icon|pwa-icon|manifest.webmanifest|favicon.ico).*)"],
};
