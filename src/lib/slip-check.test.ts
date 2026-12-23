import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Availability } from "@/lib/availability";
import { sheetLine, type BoardLine } from "@/lib/board-games";
import type { InjuryNote } from "@/lib/context";
import { gameKey, propKey, type PickCandidate } from "@/lib/pick";
import {
  checkLeg,
  checkSlip,
  ifTheySit,
  legNews,
  lineIndex,
  lineNow,
  stageOf,
  swapsFor,
  toReplace,
  type CheckLeg,
  type LineNow,
  type PriceNow,
} from "@/lib/slip-check";
import type { CheatRow, CheatSheet } from "@/lib/types";

const NOW = Date.parse("2026-12-16T01:00:00Z"); // 7 PM Central
const START = "2026-12-16T04:00:00Z"; // 10 PM Central
const FRESH = "2026-12-16T00:50:00Z";
const ADDED = "2026-12-16T00:30:00Z";

const leg = (over: Partial<CheckLeg> & { player: string }): CheckLeg => ({
  id: over.player,
  league: "NBA",
  team: "POR",
  opponent: "DEN",
  stat: "Rebounds",
  line: 4.5,
  side: "over",
  tier: "standard",
  startsAt: START,
  fairAtAdd: 0.56,
  addedAt: ADDED,
  ...over,
});
function cand(over: Partial<PickCandidate> & { player: string }): PickCandidate {
  const c: PickCandidate = {
    key: "",
    propKey: "",
    league: "NBA",
    team: "POR",
    opponent: "DEN",
    stat: "Rebounds",
    line: 4.5,
    side: "over",
    startsAt: START,
    gameKey: "",
    fair: 0.56,
    books: ["fanduel", "draftkings", "caesars", "betmgm"],
    pricesAsOf: FRESH,
    lineAsOf: FRESH,
    source: "cheatsheet",
    rowId: null,
    adjusted: null,
    ...over,
  };
  c.propKey = propKey(c.player, c.stat, c.line);
  c.key = `${c.propKey}|${c.side}`;
  c.gameKey = over.gameKey ?? gameKey(c.team, c.opponent, c.startsAt, c.player);
  return c;
}
const price = (over: Partial<PriceNow> = {}): LineNow => ({
  price: { fair: 0.56, counted: 0.55, source: "sheet", asOf: FRESH, seen: FRESH, adjusted: null, ...over },
  listed: true,
  moved: null,
});
const CLEAR: Availability = { injury: null, goalie: null, asOf: FRESH };
const listed = (level: InjuryNote["level"], over: Partial<InjuryNote> = {}): Availability => ({
  ...CLEAR,
  injury: { player: "x", team: "POR", position: null, level, status: level, part: "Illness", note: null, updated: "2026-12-15T22:10Z", returnDate: null, ...over },
});
const check = (l: CheckLeg, line: LineNow, who: Availability = CLEAR, stage: "before" | "under_way" | "logged" = "before", now = NOW) => checkLeg(l, line, who, { now, stage });
const kinds = (c: { findings: { kind: string }[] }) => c.findings.map((f) => f.kind);

describe("what became of a pick's line", () => {
  const camara = leg({ player: "Toumani Camara" });
  const now = (l: CheckLeg, cands: PickCandidate[], row?: BoardLine) => lineNow(l, lineIndex(cands), row);

  it("finds the same number, whichever side the sheet lists", () => {
    assert.equal(now(camara, [cand({ player: "Toumani Camara", fair: 0.57, counted: 0.55 })]).price?.fair, 0.57);
    const flipped = now(camara, [cand({ player: "Toumani Camara", side: "under", fair: 0.53, counted: 0.52 })]);
    assert.ok(Math.abs(flipped.price!.fair - 0.47) < 1e-9, "the sheet leans Less now, so More is the rest");
    assert.ok(Math.abs(flipped.price!.counted - 0.48) < 1e-9);
    assert.equal(flipped.listed, true);
  });

  it("says to wait when the number is newer than the prices, however good it looks", () => {
    const early = cand({ player: "Toumani Camara", fair: 0.62, counted: 0.55, early: true, since: "2026-12-16T00:52:00Z" });
    const found = check(camara, now(camara, [early])).findings.filter((f) => f.kind === "new_number");
    assert.deepEqual(found.map((f) => f.level), ["look"]);
    assert.match(found[0]!.text, /^This number was new at 6:52 PM, after the sportsbooks' prices were read\./);
    assert.deepEqual(kinds(check(camara, now(camara, [{ ...early, early: undefined }]))), []);
  });

  it("spots a moved number, and reads the pick's side of it", () => {
    const m = now(camara, [cand({ player: "Toumani Camara", line: 5.5, side: "under", fair: 0.54 })]);
    assert.equal(m.price, null);
    assert.equal(m.moved?.line, 5.5);
    assert.equal(m.moved?.pick?.side, "over");
    assert.ok(Math.abs(m.moved!.pick!.fair - 0.46) < 1e-9);
  });

  it("says when PrizePicks only offers the other side", () => {
    const less = leg({ player: "Toumani Camara", side: "under" });
    const more = cand({ player: "Toumani Camara", source: "board", rowId: "pp_1", oneWay: true });
    assert.deepEqual(now(less, [more]), { price: null, listed: true, moved: null, only: "over" });
    assert.equal(now(camara, [more]).price?.fair, 0.56);
    // Moved to a number that's only offered the other way: nothing to play in its place.
    assert.deepEqual(now(less, [{ ...more, line: 5.5 }]).moved, { line: 5.5, seen: FRESH, pick: null });
  });

  it("doesn't take tomorrow's line, another stat or another player for a move", () => {
    const others = [
      cand({ player: "Toumani Camara", line: 5.5, startsAt: "2026-12-17T04:00:00Z" }),
      cand({ player: "Toumani Camara", stat: "Points", line: 12.5 }),
      cand({ player: "Deni Avdija", line: 7.5 }),
    ];
    assert.deepEqual(now(camara, others), { price: null, listed: false, moved: null });
  });

  it("tells a line with no price from one that's gone, and from one that moved on the board", () => {
    const sheet: CheatSheet = { sport: "nba", generatedAt: FRESH, pricesAsOf: FRESH, fetchedAt: FRESH, rows: [] };
    const row = (over: Partial<CheatRow>): BoardLine =>
      sheetLine(
        { league: "NBA", player: "Toumani Camara", team: "POR", opponent: "DEN", stat: "Rebounds", line: 4.5, tier: "standard", side: "over", fair: null, books: [], startsAt: START, ...over } as CheatRow,
        sheet,
        null,
        NOW,
      );
    assert.deepEqual(now(camara, [], row({})), { price: null, listed: true, moved: null });
    // The sheet had 5.5 before the board was read at 4.5: the board's number is the newer one.
    assert.equal(now(camara, [cand({ player: "Toumani Camara", line: 5.5, lineAsOf: ADDED })], row({})).moved, null);
    assert.deepEqual(now(camara, [], row({ line: 5.5 })).moved, { line: 5.5, seen: FRESH, pick: null });
    // Goblins and demons are priced on their own row, never from the standard line.
    const demon = leg({ player: "Toumani Camara", tier: "demon", line: 7.5 });
    const g = now(demon, [cand({ player: "Toumani Camara" })], row({ tier: "demon", line: 7.5, fair: 0.3 }));
    assert.equal(g.price?.fair, 0.3);
    assert.equal(now(demon, [cand({ player: "Toumani Camara" })]).listed, false);
  });
});

describe("checking a pick before you play", () => {
  const camara = leg({ player: "Toumani Camara" });

  it("passes a healthy player on the same number at about the same chance", () => {
    assert.deepEqual(check(camara, price({ fair: 0.545 })), { leg: camara, findings: [], level: null });
  });

  it("stops on a player ruled out and looks at one in doubt", () => {
    const q = check(camara, price(), listed("questionable"));
    assert.equal(q.level, "look");
    assert.match(q.findings[0]!.text, /^Listed questionable \(illness\) as of Dec 15, 4:10 PM\.$/);
    const noted = check(camara, price(), listed("questionable", { note: "Camara (illness) is questionable for Tuesday.", returnDate: "2026-12-15" })).findings[0]!;
    assert.equal(noted.detail, "Camara (illness) is questionable for Tuesday.");
    assert.doesNotMatch(noted.text, /Due back/, "ESPN dates every questionable player back by the same day");
    assert.equal(check(camara, price(), listed("out")).level, "stop");
    const back = check(camara, price(), listed("out", { returnDate: "2026-12-15" }));
    assert.equal(back.level, "look");
    assert.match(back.findings[0]!.text, /Due back by Tue, Dec 15\.$/);
    assert.equal(check(camara, price(), listed("probable")).level, null);
  });

  it("checks who starts in goal", () => {
    const saves = leg({ player: "Michal Postava", league: "NHL", team: "DET", stat: "Goalie Saves", line: 22.5, side: "under" });
    const goalie = (starter: string, confirmed: boolean): Availability => ({ ...CLEAR, goalie: { starter, starts: starter === "Michal Postava", confirmed } });
    assert.equal(check(saves, price(), goalie("Michal Postava", true)).level, null);
    assert.equal(check(saves, price(), goalie("Michal Postava", false)).level, "unknown");
    assert.equal(check(saves, price(), goalie("Cam Talbot", true)).level, "stop");
    assert.equal(check(saves, price(), goalie("Cam Talbot", false)).level, "look");
    assert.match(check(saves, price(), CLEAR).findings[0]!.text, /doesn't say yet who starts in goal for DET/);
  });

  it("stops on a number PrizePicks doesn't have any more", () => {
    const pick = cand({ player: "Toumani Camara", line: 5.5, fair: 0.47 });
    const gone = (line: number, side: "over" | "under", seen = FRESH): LineNow => ({ price: null, listed: false, moved: { line, seen, pick: { ...pick, line, side } } });
    const harder = check(camara, gone(5.5, "over"));
    assert.equal(harder.level, "stop");
    assert.match(harder.findings[0]!.text, /^PrizePicks has 5\.5 now, not 4\.5 \(seen 6:50 PM\): harder for a More\. The sportsbooks give More 5\.5 a 47\.0% chance\.$/);
    assert.match(check(leg({ player: "x", side: "under" }), gone(5.5, "under")).findings[0]!.text, /easier for a Less/);
    // Seen at the other number only before the pick went in: it may be the old one.
    assert.equal(check(camara, gone(5.5, "over", "2026-12-16T00:10:00Z")).level, "look");
  });

  it("flags a line it can't find, and one whose chance fell", () => {
    assert.deepEqual(kinds(check(camara, { price: null, listed: false, moved: null })), ["gone"]);
    const oneWay = check(camara, { price: null, listed: true, moved: null, only: "under" });
    assert.deepEqual([kinds(oneWay), oneWay.level], [["gone"], "look"]);
    assert.match(oneWay.findings[0]!.text, /^The desk only sees Less offered on this line now, not More/);
    const unpriced = check(camara, { price: null, listed: true, moved: null });
    assert.deepEqual([kinds(unpriced), unpriced.level], [["unpriced"], "unknown"]);
    assert.match(check(camara, price({ fair: 0.53 })).findings[0]!.text, /^Its chance is down to 53\.0%, from 56\.0% when you added it\.$/);
    assert.match(check(camara, price({ fair: 0.47 })).findings[0]!.text, /^The sportsbooks now lean the other way: a 47\.0% chance/);
  });

  it("doesn't call old prices or an old number fine", () => {
    const old = "2026-12-15T21:00:00Z"; // 4 hours ago
    const c = check(camara, price({ asOf: old, seen: old }));
    assert.deepEqual([kinds(c), c.level], [["old_prices", "old_line"], "unknown"]);
    assert.match(c.findings[1]!.text, /check the app still shows 4\.5/);
  });

  it("looks again at a pick that turned good after PrizePicks was last seen with its number", () => {
    const seen = (was: number | null, lineAsOf = FRESH, counted = 0.6) =>
      check(camara, lineNow(camara, lineIndex([cand({ player: "Toumani Camara", fair: counted, counted, was, lineAsOf })]), undefined));
    const turned = seen(0.5);
    assert.deepEqual([kinds(turned), turned.level], [["old_line"], "look"]);
    assert.match(turned.findings[0]!.text, /^The sportsbooks' prices moved after the desk last saw PrizePicks with 4\.5 \(at 6:50 PM\), so it has probably changed\. Keep this pick only if the app still shows 4\.5\.$/);
    // As good then as now, or not good now either: nothing to say.
    assert.deepEqual(kinds(seen(0.6)), []);
    assert.deepEqual(kinds(seen(0.5, FRESH, 0.545)), []);
    // Seen 45 minutes ago, and no telling what it was worth then: the desk doesn't know.
    const old = seen(null, "2026-12-16T00:15:00Z");
    assert.deepEqual([kinds(old), old.level], [["old_line"], "unknown"]);
  });

  it("only watches who plays once the entry is in", () => {
    const gone: LineNow = { price: null, listed: false, moved: null };
    assert.deepEqual(kinds(check(camara, gone, listed("out"), "logged")), ["sits"]);
    const later = Date.parse(START) + 60_000;
    assert.deepEqual(kinds(check(camara, gone, listed("out"), "under_way", later)), ["started"]);
    assert.deepEqual(kinds(check(camara, gone, listed("out"), "logged", later)), []);
    const other = leg({ player: "Later Game", startsAt: "2026-12-16T06:00:00Z" });
    assert.equal(stageOf([camara, other], false, NOW), "before");
    assert.equal(stageOf([camara, other], false, later), "under_way");
    assert.equal(stageOf([camara, other], true, NOW), "logged");
  });
});

describe("what's new on a pick, in a few words", () => {
  const camara = leg({ player: "Toumani Camara" });
  const news = (line: LineNow, who: Availability = CLEAR, l = camara) => legNews(check(l, line, who));

  it("says what changed since it was taken", () => {
    assert.equal(news(price()), null);
    assert.equal(news({ price: null, listed: false, moved: { line: 5.5, seen: FRESH, pick: null } }), "PrizePicks has 5.5 now");
    assert.equal(news({ price: null, listed: false, moved: { line: 5.5, seen: "2026-12-16T00:10:00Z", pick: null } }), "PrizePicks had 5.5 earlier", "seen before the pick went in");
    assert.equal(news({ price: null, listed: true, moved: null, only: "under" }), "PrizePicks only shows Less on it now");
    assert.equal(news({ price: null, listed: false, moved: null }), "The desk can't see it any more");
    assert.equal(news(price({ fair: 0.53 })), "It was 56 when you took it");
    assert.equal(news(price(), listed("questionable")), "Listed questionable (illness)");
    assert.equal(news(price({ fair: 0.53 }), listed("questionable")), "Listed questionable (illness). It was 56 when you took it");
  });

  it("says what it couldn't check only when there's nothing else, once", () => {
    const old = "2026-12-15T21:00:00Z";
    assert.equal(news(price({ asOf: old, seen: old })), "Its prices are from 4h 0m ago");
    assert.equal(news(price({ fair: 0.53, asOf: old, seen: old })), "It was 56 when you took it");
    assert.equal(news({ price: null, listed: true, moved: null }), "No price now, so that's from when you took it");
    // A missing injury report is said once for the whole slip, not next to every pick.
    assert.equal(news(price(), { injury: null, goalie: null, asOf: null }), null);
  });
});

describe("checking the whole slip", () => {
  const five = [
    leg({ player: "Toumani Camara" }),
    leg({ player: "Victor Wembanyama", team: "SAS", opponent: "CLE" }),
    leg({ player: "Brock Faber", league: "NHL", team: "MIN", opponent: "CHI" }),
    leg({ player: "Cooper Flagg", league: "CBB", team: "DUKE", opponent: "UNC" }),
    leg({ player: "Lane Hutson", league: "NHL", team: "MTL", opponent: "BOS" }),
  ];
  const run = (over: Record<string, ReturnType<typeof checkLeg>>, stage: "before" | "logged" | "under_way" = "before", legs = five) =>
    checkSlip(
      legs.map((l) => over[l.player] ?? check(l, price())),
      { stage, entry: `flex-${legs.length}` },
    );

  it("keeps every pick's own check, for the list of them", () => {
    const c = run({ "Brock Faber": check(five[2]!, price({ fair: 0.5 })) });
    assert.deepEqual([...c.legs.keys()], five.map((l) => l.id));
    assert.deepEqual(five.map((l) => legNews(c.legs.get(l.id)!)), [null, null, "It was 56 when you took it", null, null]);
  });

  it("says all clear only when everything was checked", () => {
    assert.match(run({}).headline, /^Nothing to fix/);
    const noReport = run({ "Cooper Flagg": check(five[3]!, price(), { injury: null, goalie: null, asOf: null }) });
    assert.equal(noReport.level, "unknown");
    assert.equal(noReport.headline, "Nothing found, but 1 pick couldn't be fully checked");
    assert.deepEqual(noReport.unknowns, ["Injuries couldn't be checked for CBB. Look for news on Cooper Flagg before you play."]);
  });

  it("doesn't call a pick clear on an old injury report", () => {
    const old = { injury: null, goalie: null, asOf: "2026-12-15T20:00:00Z" };
    const c = checkSlip(
      five.slice(0, 2).map((l) => check(l, price(), old)),
      { stage: "before", entry: "power-2" },
    );
    assert.equal(c.level, "unknown");
    assert.equal(c.unknowns.length, 1, "said once for the sport");
    assert.match(c.unknowns[0]!, /^The NBA injury report is from 5h 0m ago: ESPN can't be reached for a newer one\. Look for news on .+ and .+ before you play\.$/);
    // Read 45 minutes ago or less: current enough.
    assert.equal(check(five[0]!, price(), { injury: null, goalie: null, asOf: "2026-12-16T00:20:00Z" }).level, null);
  });

  it("puts what to fix first and says what the entry would pay as", () => {
    const c = run({ "Brock Faber": check(five[2]!, price({ fair: 0.5 })), "Toumani Camara": check(five[0]!, price(), listed("out")) });
    assert.deepEqual(c.flagged.map((f) => f.leg.player), ["Toumani Camara", "Brock Faber"]);
    assert.equal(c.headline, "Fix 1 pick before you play, and look at 1 more");
    assert.equal(c.ifOut, "If Toumani Camara doesn't play, PrizePicks takes that pick out and this 5-pick Flex pays as a 4-pick Flex.");
    assert.equal(run({ "Toumani Camara": check(five[0]!, price(), listed("questionable")) }).headline, "1 pick to look at before you play");
    assert.equal(run({ "Toumani Camara": check(five[0]!, price(), listed("questionable"), "logged") }, "logged").headline, "1 player in this entry may not play");
    assert.equal(run({}, "logged").headline, "No injury news on this entry's players");
    const later = Date.parse(START) + 60_000;
    assert.equal(run({ "Toumani Camara": check(five[0]!, price(), CLEAR, "under_way", later) }, "under_way").headline, "1 game has started");
  });

  it("follows PrizePicks' rule for a player who doesn't play", () => {
    const [a, b, c] = five as [CheckLeg, CheckLeg, CheckLeg];
    const pays = (entry: string, legs: CheckLeg[], sitting: CheckLeg[]) => ifTheySit(entry, legs, sitting);
    assert.match(pays("flex-3", [a, b, c], [a])!, /this 3-pick Flex pays as a 2-pick Power\.$/);
    assert.match(pays("power-2", [a, b], [a])!, /this 2-pick Power is refunded\.$/);
    const teammate = { ...b, team: "MIN" };
    assert.match(pays("power-3", [a, teammate, c], [a])!, /is refunded, because the picks left are all on one team\.$/);
    assert.equal(
      pays("flex-5", five, [a, b]),
      "PrizePicks takes out any player who doesn't play: without Toumani Camara this 5-pick Flex pays as a 4-pick Flex, and without both it pays as a 3-pick Flex.",
    );
    assert.equal(pays("flex-5", five, []), null);
    assert.equal(pays("flex-1", [a], [a]), null);
  });

  it("suggests a different swap for each pick, and never a worse one for a pick that still plays", () => {
    const cands = [
      cand({ player: "Toumani Camara", stat: "Points", fair: 0.65 }),
      cand({ player: "Victor Wembanyama", team: "SAS", opponent: "CLE", fair: 0.64 }),
      cand({ player: "Naz Reid", team: "MIN", opponent: "PHX", fair: 0.6 }),
      cand({ player: "Devin Booker", team: "PHX", opponent: "MIN", fair: 0.59 }),
      cand({ player: "Cade Cunningham", team: "DET", opponent: "BOS", fair: 0.57 }),
    ];
    const opts = { oneGamePerLeg: true, standardFirst: true };
    const swaps = swapsFor(five, [{ id: "Toumani Camara", beat: null }, { id: "Brock Faber", beat: 0.55 }], cands, opts);
    assert.equal(swaps.get("Toumani Camara")?.c.player, "Naz Reid", "not the same player, nor one already in the slip");
    assert.equal(swaps.get("Brock Faber")?.c.player, "Cade Cunningham", "Booker shares a game with the first swap");
    assert.equal(swapsFor(five, [{ id: "Brock Faber", beat: 0.62 }], cands, opts).size, 0, "nothing better is left");
    assert.equal(swapsFor(five, [{ id: "gone", beat: null }], cands, opts).size, 0);
  });

  it("offers a swap that fits whether or not the other picks change", () => {
    const opts = { oneGamePerLeg: true, standardFirst: true };
    const jokic = leg({ player: "Nikola Jokic", team: "DEN", opponent: "POR" });
    const camara = leg({ player: "Toumani Camara", team: "POR", opponent: "DEN" });
    const hutson = cand({ player: "Cole Hutson", team: "WSH", opponent: "DAL", fair: 0.55 });
    const clingan = cand({ player: "Donovan Clingan", team: "POR", opponent: "DEN", fair: 0.54 });
    const both = [{ id: jokic.id, beat: 0.52 }, { id: camara.id, beat: null }];
    // Jokic can stay at his new number, so a pick from his game still shares it.
    const swaps = swapsFor([jokic, camara], both, [hutson, clingan], opts);
    assert.equal(swaps.get(jokic.id)?.c.player, "Cole Hutson");
    assert.deepEqual(swaps.get(camara.id)?.bent, ["same_game"]);
    // Sharing a game with a suggestion isn't sharing one with the slip.
    const leonard = cand({ player: "Ryan Leonard", team: "WSH", opponent: "DAL", fair: 0.53 });
    const two = swapsFor([jokic, camara], both, [hutson, leonard], opts);
    assert.equal(two.get(camara.id)?.c.player, "Ryan Leonard");
    assert.deepEqual(two.get(camara.id)?.bent, []);
    // With one teammate left on the slip, another from that team can't be entered, whatever else is swapped in.
    const avdija = leg({ player: "Deni Avdija", team: "POR", opponent: "DEN" });
    const left = swapsFor([camara, avdija], [{ id: camara.id, beat: null }, { id: avdija.id, beat: null }], [hutson, clingan], opts);
    assert.equal(left.get(camara.id)?.c.player, "Cole Hutson");
    assert.equal(left.get(avdija.id), undefined);
  });

  it("asks a swap to beat a pick only when that pick can still be played", () => {
    const [sits, fell, moved, gone] = five as [CheckLeg, CheckLeg, CheckLeg, CheckLeg];
    const lines = new Map<string, LineNow>([
      [sits.id, price()],
      [fell.id, price({ fair: 0.52, counted: 0.515 })],
      [moved.id, { price: null, listed: false, moved: { line: 3.5, seen: FRESH, pick: cand({ player: moved.player, line: 3.5, fair: 0.6, counted: 0.58 }) } }],
      [gone.id, { price: null, listed: false, moved: null }],
    ]);
    const flagged = [check(sits, lines.get(sits.id)!, listed("out")), ...[fell, moved, gone].map((l) => check(l, lines.get(l.id)!))];
    assert.deepEqual(flagged.map((c) => c.findings[0]?.kind), ["sits", "fell", "moved", "gone"]);
    assert.deepEqual(
      toReplace(flagged, lines).map((r) => r.beat),
      [null, 0.515, 0.58, null],
    );
  });
});
