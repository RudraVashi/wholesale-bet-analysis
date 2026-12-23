import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appChance, appEntry, appNeeds, appsNow, appsRecord, appsTitle, checkedWords, entryWords, joinApps, judgeApps, NORMAL_UNDERDOG, ownOver, venueName, type AppLine, type AppPick } from "@/lib/apps";
import { indexFeeds, type ExtraFeed, type ExtraPrice } from "@/lib/extra-books";
import { canonStatKey } from "@/lib/research";

const NOW = Date.parse("2026-12-22T23:00:00Z");
const AT = "2026-12-22T22:59:00.000Z";
const START = "2026-12-23T00:00:00.000Z";
const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} isn't within ${by} of ${b}`);

/** Five sportsbooks with a fair chance of `over` and 7% of margin on top, more of it on the unlikelier side as the desk takes it off. */
function priced(line: number, over: number, books = ["draftkings", "fanduel", "betmgm", "fanatics", "hardrock"]): ExtraPrice[] {
  let [lo, hi] = [0.5, 1];
  for (let i = 0; i < 50; i += 1) {
    const e = (lo + hi) / 2;
    if (over ** e + (1 - over) ** e > 1.07) lo = e;
    else hi = e;
  }
  return books.map((book) => ({ book: book as ExtraPrice["book"], line, over: 1 / over ** lo, under: 1 / (1 - over) ** lo, changedAt: AT, seenAt: AT }));
}
const index = (props: { player: string; stat?: string; prices: ExtraPrice[] }[]) => {
  const feed: ExtraFeed = { source: "propline", league: "NBA", fetchedAt: AT, props: props.map((p) => ({ league: "NBA", player: p.player, stat: canonStatKey(p.stat ?? "Points"), startsAt: START, prices: p.prices })) };
  return indexFeeds([feed], NOW);
};
/** A line at Underdog: its two multipliers, and prices that go with them. */
const underdog = (player: string, line: number, more = 1, less = 1, extra: Partial<AppLine> = {}): AppLine => ({
  app: "underdog",
  league: "NBA",
  player,
  team: player.toUpperCase().slice(0, 3),
  opponent: "OPP",
  stat: "Points",
  line,
  startsAt: START,
  over: { pays: 1.95 * more, times: more },
  under: { pays: 1.95 * less, times: less },
  seenAt: AT,
  ...extra,
});
const pick = (player: string, chance: number, extra: Partial<AppPick> = {}): AppPick => ({
  app: "underdog", key: player, league: "NBA", player, team: player.toUpperCase(), opponent: "OPP", stat: "Points", line: 20.5, side: "over", startsAt: START, chance, share: NORMAL_UNDERDOG.share, books: 5, seenAt: AT, pricesAsOf: AT, ...extra,
});
const healthy = () => ({ injury: null, goalie: null });

describe("the other pick'em apps", () => {
  it("asks less of a normal pick at Underdog than PrizePicks does, and by the multiplier of the others", () => {
    near(appNeeds(NORMAL_UNDERDOG, 0), 0.544, 0.001);
    near(appNeeds({ share: NORMAL_UNDERDOG.share * 0.8 }, 0), 0.544 / 0.8, 0.001);
    // At Sleeper a pick pays its own multiplier.
    near(appNeeds({ share: 1.8 }, 0), 0.5655, 0.001);
  });

  it("holds a line against the sportsbooks' prices", () => {
    const got = appChance(underdog("Ann", 20.5), index([{ player: "Ann", prices: priced(20.5, 0.57) }]))!;
    near(got.over, 0.57, 0.006);
    assert.ok(got.over < 0.57, "a little is taken off for the noise in it");
    assert.equal(got.books, 5);
    assert.equal(appChance(underdog("Ann", 20.5), index([{ player: "Ann", prices: priced(20.5, 0.57, ["draftkings", "fanduel", "betmgm"]) }])), null, "three books aren't enough");
    assert.equal(appChance(underdog("Bob", 20.5), index([{ player: "Ann", prices: priced(20.5, 0.57) }])), null);
  });

  it("takes the app's own opinion as the starting point, not 50-50", () => {
    near(ownOver(underdog("Ann", 20.5)), 0.5, 1e-9);
    const leaning = underdog("Ann", 20.5, 0.8, 1.2);
    near(ownOver(leaning), 0.6, 1e-9);
    // Where the sportsbooks agree with it there's nothing to take off, whichever side is likelier.
    near(appChance(leaning, index([{ player: "Ann", prices: priced(20.5, 0.6) }]))!.over, 0.6, 0.002);
    // One side up: its price, less what the app adds.
    near(ownOver({ app: "underdog", over: { pays: 2, times: 1 } }), 0.5 / 1.05, 1e-9);
    near(ownOver({ app: "sleeper", under: { pays: 2 } }), 1 - 0.5 / 1.124, 1e-9);
  });

  it("counts half of what prices from before a change say", () => {
    const books = index([{ player: "Ann", prices: priced(20.5, 0.6).map((p) => ({ ...p, seenAt: "2026-12-22T22:40:00.000Z" })) }]);
    const calm = appChance(underdog("Ann", 20.5, 1, 1, { since: "2026-12-22T20:00:00.000Z" }), books)!.over;
    const moved = appChance(underdog("Ann", 20.5, 1, 1, { since: "2026-12-22T22:58:00.000Z" }), books)!.over;
    near(moved - 0.5, (calm - 0.5) / 2, 0.005);
  });

  it("keeps the picks worth playing and those a strong one could carry, with what each brings", () => {
    const books = index([
      { player: "Ann", prices: priced(20.5, 0.58) },
      { player: "Bob", prices: priced(20.5, 0.53) },
      { player: "Cy", prices: priced(20.5, 0.5) },
      { player: "Dee", prices: priced(20.5, 0.42) },
    ]);
    const got = judgeApps([underdog("Ann", 20.5), underdog("Bob", 20.5), underdog("Cy", 20.5), underdog("Dee", 20.5, 0.9, 1.1), underdog("Eve", 20.5)], books, {}, NOW);
    assert.deepEqual(got.read, [{ app: "underdog", lines: 4, at: AT }]);
    assert.deepEqual(got.picks.map((p) => [p.player, p.side, p.times]), [["Dee", "under", 1.1], ["Ann", "over", undefined], ["Bob", "over", undefined]]);
    near(got.picks[0]!.share, Math.sqrt(3.5) * 1.1, 1e-9);
  });

  it("leaves out started games, far ones, old numbers and a pick whose multiplier isn't known", () => {
    const books = index([{ player: "Ann", prices: priced(20.5, 0.6) }]);
    const none = (extra: Partial<AppLine>) => assert.deepEqual(judgeApps([underdog("Ann", 20.5, 1, 1, extra)], books, {}, NOW).picks, []);
    none({ startsAt: "2026-12-22T22:00:00.000Z" });
    none({ startsAt: "2026-12-25T22:00:00.000Z" });
    none({ seenAt: "2026-12-22T22:20:00.000Z" });
    none({ over: { pays: 1.95 } });
    assert.equal(judgeApps([underdog("Ann", 20.5)], books, {}, NOW).picks.length, 1);
  });

  it("joins what was judged in parts", () => {
    const part = (player: string, chance: number, at: string) => ({ picks: [pick(player, chance)], read: [{ app: "underdog" as const, lines: 10, at }] });
    const all = joinApps([part("Ann", 0.55, AT), part("Bob", 0.57, "2026-12-22T22:50:00.000Z")]);
    assert.deepEqual(all.picks.map((p) => p.player), ["Bob", "Ann"]);
    assert.deepEqual(all.read, [{ app: "underdog", lines: 20, at: "2026-12-22T22:50:00.000Z" }]);
  });
});

describe("a 2-pick at another app", () => {
  it("is the two best from different games, when they make money together", () => {
    const e = appEntry([pick("Ann", 0.58), pick("Bob", 0.575, { team: "ANN" }), pick("Cy", 0.56)], 0.02)!;
    assert.deepEqual(e.picks.map((p) => p.player), ["Ann", "Cy"], "Bob's game is Ann's");
    near(e.pays, 3.5, 1e-9);
    near(e.both, 0.58 * 0.56, 1e-9);
    assert.equal(appEntry([pick("Ann", 0.58)], 0.02), null);
    assert.equal(appEntry([pick("Ann", 0.54), pick("Cy", 0.53)], 0.02), null);
    // A strong one carries one that's short by itself.
    assert.deepEqual(appEntry([pick("Cy", 0.53), pick("Ann", 0.6)], 0.02)!.picks.map((p) => p.player), ["Ann", "Cy"]);
  });

  it("says what it comes to and when to leave it", () => {
    const e = appEntry([pick("Ann", 0.58), pick("Cy", 0.56)], 0.02)!;
    assert.deepEqual(entryWords(e, 0.02), [
      "Both hit about 32 times in 100, so it loses more often than it wins. At about 3.5×, every $10 gets back about $11.37 on average.",
      "Skip it if the app shows another number or pays less than 3.2×.",
    ]);
  });
});

describe("where an entry was played", () => {
  it("is said by name, and left out when it isn't an app or a sportsbook", () => {
    assert.deepEqual(["prizepicks", "underdog", "sleeper", "fanduel"].map(venueName), ["PrizePicks", "Underdog", "Sleeper", "FanDuel"]);
    assert.deepEqual(["other", "game-lines"].map(venueName), [null, null]);
  });
});

describe("the apps you use", () => {
  const seen = { picks: [pick("Ann", 0.58), pick("Cy", 0.56), pick("Dee", 0.55), pick("Low", 0.53), pick("Sue", 0.57, { app: "sleeper", share: 1.9 })], read: [{ app: "underdog" as const, lines: 300, at: AT }] };
  const at = (over: Partial<Parameters<typeof appsNow>[1]> = {}) => appsNow(seen, { chosen: ["underdog", "sleeper"], minEv: 0.02, know: healthy, now: NOW, ...over });

  it("lists each with what to play together, and what else is good by itself", () => {
    const [u, s] = at();
    assert.deepEqual(u!.entry!.picks.map((p) => p.player), ["Ann", "Cy"]);
    assert.deepEqual(u!.good.map((p) => p.player), ["Dee"], "the near miss isn't called good");
    assert.deepEqual(u!.near.map((p) => p.player), ["Low"]);
    assert.deepEqual([u!.lines, u!.at], [300, AT]);
    assert.equal(s!.entry, null);
    assert.deepEqual(s!.good.map((p) => p.player), ["Sue"]);
    assert.deepEqual([s!.lines, s!.at], [0, null]);
    assert.equal(appsTitle(at()), "Underdog and Sleeper have four good picks right now");
  });

  it("leaves out apps you don't use, players who may not play, and numbers seen a while ago", () => {
    assert.deepEqual(at({ chosen: ["sleeper"] }).map((a) => a.app), ["sleeper"]);
    const hurt = { player: "Ann", team: "ANN", position: null, level: "questionable" as const, status: "Questionable", part: null, note: null, updated: null, returnDate: null };
    assert.deepEqual(at({ know: (p) => ({ injury: p.player === "Ann" ? hurt : null, goalie: null }) })[0]!.entry!.picks.map((p) => p.player), ["Cy", "Dee"]);
    const later = at({ now: NOW + 40 * 60_000 });
    assert.ok(later.every((a) => !a.entry && !a.good.length && a.at == null));
  });

  it("says so when there's nothing, or no app is chosen", () => {
    const looked = (seen: Parameters<typeof appsNow>[0]) => appsNow(seen, { chosen: ["underdog", "sleeper"], minEv: 0.02, know: healthy, now: NOW });
    const none = looked({ picks: [], read: [{ app: "underdog", lines: 1926, at: AT }, { app: "sleeper", lines: 892, at: "2026-12-22T22:55:00.000Z" }] });
    assert.equal(appsTitle(none), "Nothing worth playing on Underdog or Sleeper right now");
    assert.match(checkedWords(none)!, /^1,926 lines on Underdog and 892 on Sleeper, from \d+:55 [AP]M$/);
    assert.equal(appsTitle(looked(undefined)), "The desk can't see Underdog or Sleeper right now");
    assert.equal(checkedWords(looked(undefined)), null);
    assert.equal(appsTitle([]), "No other apps chosen");
    assert.equal(appsTitle(at({ chosen: ["sleeper"] })), "Sleeper has one good pick right now");
  });

  it("keeps score of each app's picks", () => {
    assert.equal(appsRecord({}, ["underdog"]), null);
    assert.equal(appsRecord({ underdog: { graded: 9, hits: 5, expected: 5.1 }, sleeper: { graded: 2, hits: 0, expected: 1 } }, ["underdog"]), "On Underdog 5 of 9 hit, and their chances said about 5. That's too few to prove anything yet.");
  });
});
