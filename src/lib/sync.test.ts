import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PickRecord } from "@/lib/pick";
import { mergeById, mergePicks, resolveConflict } from "@/lib/sync";

const pick = (id: string, day: string, lockedAt: string, extra: Partial<PickRecord> = {}): PickRecord => ({
  id,
  day,
  lockedAt,
  key: id,
  confidence: "medium",
  threshold: 0.577,
  partner: null,
  result: "open",
  kind: "pick",
  league: "NBA",
  player: id,
  team: "MEM",
  opponent: "MIL",
  stat: "Points",
  line: 8.5,
  side: "under",
  startsAt: `${day}T23:00:00Z`,
  fair: 0.6,
  books: ["novig"],
  adjusted: false,
  rowId: null,
  ...extra,
});

describe("device sync merges", () => {
  it("keeps every bet from both devices, newest first", () => {
    const pc = [
      { id: "a", placedAt: "2026-12-10T10:00:00Z", stake: 5 },
      { id: "b", placedAt: "2026-12-11T10:00:00Z", stake: 5 },
    ];
    const phone = [
      { id: "c", placedAt: "2026-12-12T10:00:00Z", stake: 2 },
      { id: "a", placedAt: "2026-12-10T10:00:00Z", stake: 9 },
    ];
    const merged = mergeById(pc, phone);
    assert.deepEqual(
      merged.map((b) => b.id),
      ["c", "b", "a"],
    );
    // This device's edit wins for a bet both have.
    assert.equal(merged.find((b) => b.id === "a")!.stake, 9);
  });

  it("keeps graded picks and one pick per game day", () => {
    const graded = pick("p1", "2026-12-11", "2026-12-11T15:00:00Z", { result: "hit" });
    const open = { ...graded, result: "open" as const };
    // The same pick, graded on the PC and still open on the phone: graded wins either way round.
    assert.equal(mergePicks([graded], [open])[0]!.result, "hit");
    assert.equal(mergePicks([open], [graded])[0]!.result, "hit");
    // Both devices locked a different pick for the same day: the earlier lock counts.
    const early = pick("early", "2026-12-12", "2026-12-12T14:00:00Z");
    const late = pick("late", "2026-12-12", "2026-12-12T16:00:00Z");
    const merged = mergePicks([early], [late, graded]);
    assert.deepEqual(merged.map((r) => r.id).sort(), ["early", "p1"]);
  });

  it("takes the other device's slip or settings until this one has synced", () => {
    assert.deepEqual(resolveConflict("desk.slip.v1", ["theirs"], ["mine"], false), ["theirs"]);
    assert.deepEqual(resolveConflict("desk.slip.v1", ["theirs"], ["mine"], true), ["mine"]);
    assert.deepEqual(resolveConflict("desk.settings.v1", { a: 1 }, null, true), { a: 1 });
    assert.equal((resolveConflict("desk.ledger.v1", [{ id: "x" }], [{ id: "y" }], false) as unknown[]).length, 2);
  });
});
