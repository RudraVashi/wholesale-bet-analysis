"use client";

import { Compass, X } from "lucide-react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { useStored } from "@/lib/client/store";

/** Kept on this device only: each device gets the welcome once. */
export const INTRO_KEY = "desk.intro.v1";

/** A first-visit pointer to the guide. Dismissed for good with one click. */
export function IntroCard() {
  const [dismissed, setDismissed, hydrated] = useStored<boolean>(INTRO_KEY, false);
  if (!hydrated || dismissed) return null;
  return (
    <section className="flex flex-wrap items-start gap-3 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-4 py-3" aria-label="Welcome">
      <Compass size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
        <div className="font-medium text-[var(--fg)]">New here? This desk compares PrizePicks lines with what the sportsbooks think.</div>
        <div className="text-[var(--fg-muted)]">
          When the books give a pick a better chance than PrizePicks&apos; payout needs, it shows in green. The{" "}
          <Link className="link" href="/guide">
            two-minute guide
          </Link>{" "}
          explains the one number that matters and a routine that works.
        </div>
      </div>
      <div className="flex items-center gap-1">
        <Link href="/guide" className={buttonVariants({ size: "sm" })}>
          Read the guide
        </Link>
        <Button size="sm" variant="ghost" aria-label="Dismiss the welcome" onClick={() => setDismissed(true)}>
          <X size={14} />
        </Button>
      </div>
    </section>
  );
}
