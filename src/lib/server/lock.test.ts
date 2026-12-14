import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { noteFailure, noteSuccess, sameText, unlockToken, waitSeconds } from "@/lib/server/lock";

describe("phone passcode lock", () => {
  it("makes a stable token that changes with the passcode", async () => {
    const a = await unlockToken("123456");
    assert.equal(a, await unlockToken("123456"));
    assert.notEqual(a, await unlockToken("123457"));
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.ok(sameText(a, a));
    assert.ok(!sameText(a, a.slice(1)));
  });

  it("slows down repeated wrong guesses", () => {
    const now = 1_000_000;
    for (let i = 0; i < 5; i += 1) noteFailure(now);
    assert.equal(waitSeconds(now), 0);
    noteFailure(now);
    assert.equal(waitSeconds(now), 30);
    noteFailure(now);
    assert.equal(waitSeconds(now), 60);
    noteSuccess();
    assert.equal(waitSeconds(now), 0);
  });
});
