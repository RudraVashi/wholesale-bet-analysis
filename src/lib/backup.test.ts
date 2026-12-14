import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeBackup, parseBackup } from "@/lib/backup";

const NOW = new Date("2026-12-14T18:00:00Z");
const raw = {
  "desk.ledger.v1": JSON.stringify([{ id: "a" }, { id: "b" }]),
  "desk.slip.v1": JSON.stringify([{ id: "l1" }]),
  "desk.settings.v1": JSON.stringify({ bankroll: 500 }),
  "desk.sync.v1": JSON.stringify({ rev: 3 }),
  "desk.grades.v1": JSON.stringify({}),
  "other.app": JSON.stringify(1),
  "desk.broken.v1": "{not json",
};

describe("backup", () => {
  it("keeps the desk's own data and leaves out sync bookkeeping and caches", () => {
    const b = makeBackup(raw, NOW);
    assert.deepEqual(Object.keys(b.data).sort(), ["desk.ledger.v1", "desk.settings.v1", "desk.slip.v1"]);
    assert.equal(b.exportedAt, NOW.toISOString());
  });

  it("round-trips and summarizes", () => {
    const parsed = parseBackup(JSON.stringify(makeBackup(raw, NOW)));
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.summary.bets, 2);
    assert.equal(parsed.summary.slipLegs, 1);
    assert.equal(parsed.summary.settings, true);
    assert.deepEqual(parsed.backup.data["desk.settings.v1"], { bankroll: 500 });
  });

  it("refuses files that aren't a desk backup or are damaged", () => {
    assert.equal(parseBackup("hello").ok, false);
    assert.equal(parseBackup(JSON.stringify({ app: "other", version: 1, data: {} })).ok, false);
    assert.equal(parseBackup(JSON.stringify({ app: "edge-desk", version: 99, data: { "desk.slip.v1": [] } })).ok, false);
    const damaged = parseBackup(JSON.stringify({ app: "edge-desk", version: 1, data: { "desk.ledger.v1": { not: "a list" } } }));
    assert.equal(damaged.ok, false);
    if (!damaged.ok) assert.match(damaged.error, /Nothing was changed/);
    const sneaky = parseBackup(JSON.stringify({ app: "edge-desk", version: 1, data: { "desk.sync.v1": {}, "evil.key": 1 } }));
    assert.equal(sneaky.ok, false, "only skipped or foreign keys means nothing to restore");
  });
});
