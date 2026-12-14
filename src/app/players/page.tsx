import { Suspense } from "react";
import { PlayersView } from "@/components/players/players-view";

export default function PlayersPage() {
  return (
    <Suspense fallback={<div className="text-[13px] text-[var(--fg-dim)]">Loading players…</div>}>
      <PlayersView />
    </Suspense>
  );
}
