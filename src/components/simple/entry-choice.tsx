import { Segments } from "@/components/simple/parts";
import type { SlipDesk } from "@/lib/client/slip-desk";
import { entryKey } from "@/lib/pricing/pickem";

/** Power or Flex, the choice the app gives, with the better one picked. `past`: it's in, so better doesn't matter any more. Nothing when there's only one. */
export function EntryChoice({ desk: { ranked, best, selected, choose }, past }: { desk: SlipDesk; past?: boolean }) {
  if (ranked.length < 2) return null;
  const top = best && !past && entryKey(best.entry);
  return (
    <Segments
      label={past ? "How you entered it" : "How to enter it"}
      value={selected && entryKey(selected.entry)}
      onChange={choose}
      options={[...ranked]
        .sort((a, b) => b.entry.entryType.localeCompare(a.entry.entryType))
        .map(({ entry }) => ({
          value: entryKey(entry),
          text: (
            <>
              {entry.entryType === "power" ? "Power Play" : "Flex Play"}
              {top === entryKey(entry) ? <span className="ml-1.5 text-[13px] font-normal text-[var(--fg-muted)]">better</span> : null}
            </>
          ),
        }))}
    />
  );
}
