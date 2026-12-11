import "server-only";
import type { NextRequest } from "next/server";

/**
 * Routes that spend API credits or clear the cache only answer requests made
 * by this app's own pages. A link or form on another site cannot trigger them.
 */
export function isSameOrigin(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (!origin) return site === "same-origin";
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}
