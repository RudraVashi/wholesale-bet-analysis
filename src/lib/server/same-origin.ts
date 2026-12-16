import type { NextRequest } from "next/server";

/**
 * Routes that spend API credits or clear the cache only answer requests made
 * by this app's own pages. A link or form on another site cannot trigger them.
 *
 * Browsers say where a request comes from in Sec-Fetch-Site, but only over https or on
 * localhost. On a phone, which opens the desk over plain http on the home network, a page's
 * own GET carries neither that nor an Origin, just the page it came from (Referer). Another
 * site can leave that out, but can't make it say this one.
 */
export function isSameOrigin(req: Pick<NextRequest, "headers">): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const from = req.headers.get("origin") ?? (site ? null : req.headers.get("referer"));
  if (!from) return site === "same-origin";
  try {
    return new URL(from).host === req.headers.get("host");
  } catch {
    return false;
  }
}
