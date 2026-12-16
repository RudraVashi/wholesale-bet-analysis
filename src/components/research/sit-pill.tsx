import { StatusPill } from "@/components/ui/status";
import { mayNotPlay, sitLabel, sitSentence, surelyOut, type Known } from "@/lib/availability";
import { stamp } from "@/lib/format";

/** Marks a player who may not play: "Questionable", "Out", "Not starting", with ESPN's note on hover. Nothing for anyone else. */
export function SitPill({ who, startsAt, className }: { who: Known; startsAt: string | null; className?: string }) {
  if (!mayNotPlay(who)) return null;
  const i = who.injury;
  const title = [
    sitSentence(who),
    i?.note ? `ESPN: ${i.note}` : null,
    i?.updated ? `Updated ${stamp(i.updated)}.` : null,
    "The desk doesn't build picks on players who may sit.",
  ]
    .filter(Boolean)
    .join(" ");
  return <StatusPill state={surelyOut(who, startsAt) ? "stale" : "warn"} label={sitLabel(who) ?? "May not play"} title={title} className={className} />;
}
