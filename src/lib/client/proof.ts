"use client";

import { useEffect, useMemo, useState } from "react";
import { useSettings, useStatus } from "@/lib/client/desk";
import { barsFrom } from "@/lib/plain";
import type { PregameStatus } from "@/lib/pregame";
import { proofOf, type Proof } from "@/lib/proof";

/** What the picks the desk finds before games have proved so far (see lib/proof), and the record behind it. Free to ask. Null until it's in. */
export function useProof(): { proof: Proof; status: PregameStatus } | null {
  const [status, setStatus] = useState<PregameStatus | null>(null);
  const { payouts } = useStatus();
  const { settings } = useSettings();
  useEffect(() => {
    let gone = false;
    fetch("/api/pregame", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as PregameStatus) : null))
      .then((s) => {
        if (!gone && s?.record) setStatus(s);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  return useMemo(() => status && { status, proof: proofOf(status.record, status.older, barsFrom(payouts, settings.minEdge, settings.minEv)) }, [status, payouts, settings.minEdge, settings.minEv]);
}
