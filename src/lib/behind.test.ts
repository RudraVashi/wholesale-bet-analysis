import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { behindLabel, behindOf, behindStory, lineLags } from "@/lib/behind";

const NOW = Date.parse("2026-12-15T20:00:00.000Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe("lines PrizePicks hasn't moved", () => {
  it("flags the side the books' number has moved past", () => {
    const opened = { from: 25.5, to: 27.5, over: 0.5, now: 0.575 };
    const more = behindOf({ side: "over", chance: 0.57, line: 25.5, number: 27.5, opened })!;
    assert.deepEqual(more, { side: "over", kind: "number", number: 27.5, from: 25.5, was: 0.5, now: 0.575 });
    assert.equal(behindLabel(more), "Books moved 25.5 → 27.5");
    assert.equal(behindOf({ side: "under", chance: 0.6, line: 25.5, number: 27.5, opened }), null);

    const down = { from: 25.5, to: 22.5, over: 0.5, now: 0.4 };
    const less = behindOf({ side: "under", chance: 0.6, line: 25.5, number: 22.5, opened: down })!;
    assert.equal(less.from, 25.5);
    assert.ok(Math.abs(less.was! - 0.5) < 1e-12 && Math.abs(less.now! - 0.6) < 1e-12);
  });

  it("says where the books are when they opened there, or their opening isn't known", () => {
    const never = behindOf({ side: "over", chance: 0.57, line: 25.5, number: 27.5, opened: { from: 27.5, to: 27.5, over: 0.57, now: 0.575 } })!;
    assert.equal(never.from, null);
    assert.equal(behindLabel(never), "Books at 27.5");
    assert.equal(behindLabel(behindOf({ side: "over", chance: 0.57, line: 25.5, number: 27.5 })!), "Books at 27.5");
    // Coming back toward PrizePicks' number isn't a move it missed.
    assert.equal(behindOf({ side: "over", chance: 0.57, line: 25.5, number: 27.5, opened: { from: 29.5, to: 27.5, over: 0.64, now: 0.575 } })!.from, null);
  });

  it("says nothing about half a point that's worth next to nothing", () => {
    assert.equal(behindOf({ side: "over", chance: 0.515, line: 25, number: 25.5 }), null);
    assert.equal(behindOf({ side: "over", chance: 0.54, line: 25, number: 25.5 })!.kind, "number");
  });

  it("flags a price that moved at the same number, when it moved enough", () => {
    const at = (now: number, side: "over" | "under" = "over") => behindOf({ side, chance: side === "over" ? now : 1 - now, line: 25.5, number: 25.5, opened: { from: 25.5, to: 25.5, over: 0.5, now } });
    assert.equal(at(0.56)!.kind, "price");
    assert.equal(behindLabel(at(0.56)!), "Books moved toward More");
    assert.equal(behindLabel(at(0.44, "under")!), "Books moved toward Less");
    assert.equal(at(0.52), null);
    assert.equal(at(0.56, "under"), null);
    assert.equal(behindOf({ side: "over", chance: 0.57, line: 25.5, number: null }), null);
  });

  it("tells the story, and asks to check a number read before the books' latest prices", () => {
    const b = behindOf({ side: "over", chance: 0.57, line: 25.5, number: 27.5, opened: { from: 25.5, to: 27.5, over: 0.5, now: 0.575 } })!;
    const fresh = behindStory(b, { line: 25.5, lineAsOf: ago(4), pricesAsOf: ago(10), now: NOW });
    assert.match(fresh.text, /opened at 25\.5 and now hang 27\.5/);
    assert.match(fresh.text, /PrizePicks had 25\.5 when it was last read 4m ago/);
    assert.match(fresh.text, /More 25\.5 was worth 50\.0% when they opened and 57\.5% at their prices now/);
    assert.equal(fresh.check, null);
    const old = behindStory(b, { line: 25.5, lineAsOf: ago(180), pricesAsOf: ago(10), now: NOW });
    assert.match(old.check!, /Check the app still shows 25\.5/);
    assert.ok(lineLags(null, ago(5)));
    assert.ok(!lineLags(ago(12), ago(5)));
  });
});
