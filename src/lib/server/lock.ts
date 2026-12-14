/**
 * The passcode lock for the phone server (npm run phone). It is only on when
 * DESK_LOCK=1, which that script sets; the PC dev server stays open. A device
 * that enters DESK_PASSCODE gets a cookie holding a keyed hash of it, so
 * changing the passcode signs every device out.
 */

export const UNLOCK_COOKIE = "desk_unlock";
export const UNLOCK_DAYS = 180;

export const lockOn = () => process.env.DESK_LOCK === "1";
export const passcode = () => (process.env.DESK_PASSCODE ?? "").trim() || null;

/** Hex HMAC-SHA256 of a fixed label, keyed by the passcode. Web Crypto, so it runs in the proxy too. */
export async function unlockToken(code: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("edge-desk-unlock-v1"));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Same-length strings compared without an early exit. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Wrong guesses slow down: free for 5, then 30 s doubling to 15 minutes. One counter per server. */
const FREE_TRIES = 5;
let failures = 0;
let blockedUntil = 0;

export function waitSeconds(now = Date.now()): number {
  return Math.max(0, Math.ceil((blockedUntil - now) / 1000));
}

export function noteFailure(now = Date.now()) {
  failures += 1;
  if (failures > FREE_TRIES) blockedUntil = now + Math.min(15 * 60, 30 * 2 ** (failures - FREE_TRIES - 1)) * 1000;
}

export function noteSuccess() {
  failures = 0;
  blockedUntil = 0;
}
