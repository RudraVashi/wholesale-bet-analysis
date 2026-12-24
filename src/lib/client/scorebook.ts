"use client";

import { useEffect, useState } from "react";
import type { ScorebookStatus } from "@/lib/scorebook-status";

/** What the scored nights come to (see lib/scorebook-status). Free to ask. Null until it's in. */
export function useScorebook(): ScorebookStatus | null {
  const [status, setStatus] = useState<ScorebookStatus | null>(null);
  useEffect(() => {
    let gone = false;
    fetch("/api/scorebook", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as ScorebookStatus) : null))
      .then((s) => {
        if (!gone && s?.ideas) setStatus(s);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  return status;
}
