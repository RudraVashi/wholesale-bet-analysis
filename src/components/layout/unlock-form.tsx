"use client";

import { Lock } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/** Only paths on this site: never send someone elsewhere after unlocking. */
function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/unlock") ? next : "/";
}

export function UnlockForm() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: code }) });
      const body = (await res.json()) as { ok: boolean; message?: string };
      if (body.ok) {
        // A full load, so every page and the device sync start with the new cookie.
        window.location.assign(safeNext());
        return;
      }
      setMessage(body.message ?? "Couldn't unlock.");
    } catch {
      setMessage("Couldn't reach the desk. Is npm run phone still running on your PC?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm pt-10">
      <Card>
        <CardBody className="space-y-4">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <Lock size={16} aria-hidden /> Enter your desk passcode
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
            It was shown in the window where you ran <code className="num">npm run phone</code> on your PC, and it&apos;s saved there in{" "}
            <code className="num">.env.local</code>. This phone stays unlocked for six months.
          </p>
          <form onSubmit={submit} className="space-y-3">
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              autoFocus
              aria-label="Passcode"
              placeholder="Passcode"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="h-11 text-center text-[18px] tracking-[0.3em]"
            />
            <Button type="submit" className="h-11 w-full" disabled={busy || code.trim().length === 0}>
              {busy ? "Checking…" : "Unlock"}
            </Button>
          </form>
          {message ? (
            <p role="alert" className="text-[12.5px] text-[var(--fg)]">
              {message}
            </p>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
