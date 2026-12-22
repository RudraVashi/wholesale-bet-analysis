import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  groupGames,
  lineBehind,
  loadedFor,
  mergeLines,
  pricedAt,
  readFor,
  sheetLine,
  slotsOf,
  slotWindow,
  sourceCounts,
  sureEdge,
  type BoardLine,
  type LineSource,
} from "@/lib/board-games";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { candidatesFromBoard, candidatesFromCheatSheet } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { priceRow } from "@/lib/pricing/price-row";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { CheatRow, CheatSheet, PropRow, Quote, SlotRead } from "@/lib/types";

const NOW = Date.parse("2026-12-14T20:00:00.000Z");
const SEVEN = "2026-12-15T00:00:00.000Z"; // 7 PM Eastern
const BE = 0.5774; // a 2-pick power play's break-even

function sheetRow(over: Partial<CheatRow> = {}): CheatRow {
  return {
    section: "priced",
    adjustedPayout: false,
    league: "NBA",
    player: "Tyrese Maxey",
    team: "PHI",
    opponent: "ORL",
    startsAt: SEVEN,
    stat: "Points",
    line: 26.5,
    tier: "standard",
    side: "over",
    fair: 0.62,
    books: ["fanduel", "novig", "draftkings"],
    ...over,
  };
}

function sheet(rows: CheatRow[], generatedAt = "2026-12-14T19:50:00.000Z"): CheatSheet {
  return { sport: "nba", generatedAt, pricesAsOf: "2026-12-14T19:45:00.000Z", fetchedAt: "2026-12-14T19:55:00.000Z", rows };
}

function quote(book: string, side: "over" | "under", line: number, american: number): Quote {
  const decimal = american > 0 ? 1 + american / 100 : 1 + 100 / -american;
  return { book, side, line, sameLine: true, american, decimal, contract: null, implied: 1 / decimal, stale: false, observedAt: "2026-12-14T19:00:00.000Z" };
}

function propRow(over: Partial<PropRow> = {}): PropRow {
  return {
    id: "pp_1",
    league: "NBA",
    player: "Tyrese Maxey",
    team: "PHI",
    opponent: "ORL",
    stat: "Points",
    period: "Full game",
    line: 26.5,
    tier: "standard",
    canMore: true,
    canLess: true,
    startsAt: SEVEN,
    observedAt: "2026-12-14T17:30:00.000Z",
    fixtureId: null,
    playerId: null,
    matched: true,
    unmatchedReason: null,
    quotes: [quote("fanduel", "over", 26.5, -130), quote("fanduel", "under", 26.5, 100), quote("novig", "over", 26.5, -125), quote("novig", "under", 26.5, 105)],
    api: { noVig: null, novigFair: null },
    ...over,
  };
}

function line(source: LineSource, over: Partial<PropRow> = {}): BoardLine {
  return { ...priceRow(propRow(over), DEFAULT_SETTINGS, FALLBACK_PAYOUTS, NOW), source };
}

describe("board: free sheet lines", () => {
  it("shows a sheet-only line for what it's worth: one side, low confidence, a quarter of its lean", () => {
    const l = sheetLine(sheetRow({ side: "under", fair: 0.6 }), sheet([]), BE, NOW);
    assert.equal(l.source, "sheet");
    assert.ok(Math.abs(l.fair!.under - 0.6) < 1e-9);
    assert.ok(Math.abs(l.fair!.over - 0.4) < 1e-9);
    assert.deepEqual(l.legs.map((x) => x.side), ["under"]);
    const leg = l.bestLeg!;
    assert.ok(Math.abs(leg.fair - 0.6) < 1e-9);
    assert.ok(leg.counted > 0.52 && leg.counted < 0.53, `counted ${leg.counted}`);
    assert.equal(l.fair!.confidence, "low");
    assert.ok(Math.abs(leg.edge! - (leg.counted - BE)) < 1e-9);
    assert.ok(l.fair!.se > 0);
    assert.equal(l.opportunities.length, 0);
    assert.equal(l.row.observedAt, "2026-12-14T19:50:00.000Z");
  });

  it("carries what the server worked out for a line the books price", () => {
    const opened = { from: 26.5, to: 28.5, over: 0.5, now: 0.61 };
    const r = sheetRow({
      fair: 0.61,
      basis: "books",
      counted: 0.604,
      se: 0.06,
      pricesAsOf: "2026-12-14T19:30:00.000Z",
      extra: { fair: 0.61, books: ["fanduel", "novig", "draftkings"], asOf: "2026-12-14T19:30:00.000Z", number: 28.5, moved: true, opened },
    });
    const l = sheetLine(r, sheet([r]), BE, NOW);
    assert.deepEqual([l.fair!.method, l.fair!.typical, l.fair!.confidence, l.fair!.se], ["moved", 28.5, "high", 0.06]);
    assert.equal(l.bestLeg!.counted, 0.604);
    assert.deepEqual(l.row.opened, opened);
    assert.equal(l.sheet!.pricesAsOf, "2026-12-14T19:30:00.000Z");
  });

  it("leaves unpriced lines without a fair price and goblins without an edge", () => {
    const none = sheetLine(sheetRow({ fair: null, books: [] }), sheet([]), BE, NOW);
    assert.equal(none.fair, null);
    assert.equal(none.legs.length, 0);
    const goblin = sheetLine(sheetRow({ tier: "goblin", line: 22.5, fair: 0.71 }), sheet([]), BE, NOW);
    assert.equal(goblin.bestLeg!.edge, null);
    assert.equal(goblin.breakEven, null);
    // Goblin lines aren't set near 50%, so their chance isn't pulled toward it.
    assert.equal(goblin.bestLeg!.counted, 0.71);
  });

  it("uses the row id a Pick of the Day leg gets, so the slip sees one pick", () => {
    const r = sheetRow();
    const l = sheetLine(r, sheet([r]), BE, NOW);
    const leg = candidateSlipLeg(candidatesFromCheatSheet(sheet([r]))[0]!);
    assert.equal(leg.rowId, l.row.id);
    assert.equal(leg.id, `${l.row.id}:over`);
  });

  it("marks a line started once its game begins", () => {
    const l = sheetLine(sheetRow({ startsAt: "2026-12-14T19:00:00.000Z" }), sheet([]), BE, NOW);
    assert.equal(l.started, true);
  });
});

describe("board: merging sources", () => {
  it("keeps the paid page's row over the sheet at the same number", () => {
    const paid = line("compare");
    const free = sheetLine(sheetRow(), sheet([]), BE, NOW);
    const out = mergeLines([[paid], [free]]);
    assert.equal(out.length, 1);
    assert.equal(out[0]!.source, "compare");
    assert.equal(out[0]!.moved, undefined);
  });

  it("follows a moved line to the newer number and says where it was", () => {
    const paid = line("compare", { line: 25.5 }); // seen 17:30
    const free = sheetLine(sheetRow({ line: 26.5 }), sheet([]), BE, NOW); // built 19:50
    const out = mergeLines([[paid], [free]]);
    assert.equal(out.length, 1);
    assert.equal(out[0]!.source, "sheet");
    assert.equal(out[0]!.row.line, 26.5);
    assert.deepEqual(out[0]!.moved, { from: 25.5, source: "compare", at: "2026-12-14T17:30:00.000Z" });
  });

  it("prefers a loaded line to the sheet and the paid page to a loaded line", () => {
    const loaded = line("slot", { observedAt: "2026-12-14T19:58:00.000Z" });
    const free = sheetLine(sheetRow(), sheet([]), BE, NOW);
    assert.equal(mergeLines([[loaded], [free]])[0]!.source, "slot");
    const paid = line("compare");
    assert.equal(mergeLines([[paid], [loaded]])[0]!.source, "compare");
  });

  it("takes the newest sighting's time when a later source confirms the number", () => {
    const paid = line("compare"); // seen 17:30
    const loaded = line("slot", { observedAt: "2026-12-14T19:58:00.000Z" });
    const [out] = mergeLines([[paid], [loaded]]);
    assert.equal(out!.source, "compare");
    assert.equal(out!.row.observedAt, "2026-12-14T19:58:00.000Z");
    assert.equal(out!.moved, undefined);
  });

  it("prefers a line with a fair price to a paid one whose prices no longer count", () => {
    const paid = line("compare", { quotes: [] });
    assert.equal(paid.fair, null);
    const free = sheetLine(sheetRow(), sheet([]), BE, NOW);
    assert.equal(mergeLines([[paid], [free]])[0]!.source, "sheet");
  });

  it("takes the price off a line that can't be right next to the player's better-backed one", () => {
    const page = line("compare");
    const odd = sheetRow({ tier: "demon", line: 31.5, fair: 0.6, books: ["novig"], basis: "sheet", counted: 0.6 });
    const free = sheetLine(odd, sheet([odd]), BE, NOW);
    const fine = sheetRow({ tier: "goblin", line: 19.5, fair: 0.85, books: ["novig"], basis: "sheet", counted: 0.85 });
    const merged = mergeLines([[page], [free, sheetLine(fine, sheet([fine]), BE, NOW)]]);
    const at = (n: number) => merged.find((l) => l.row.line === n)!;
    assert.deepEqual([at(31.5).fair, at(31.5).bestLeg, at(31.5).legs, at(31.5).crossed], [null, null, [], true]);
    assert.deepEqual([at(31.5).sheet!.row.fair, at(31.5).sheet!.row.unused], [null, "order"]);
    assert.deepEqual([at(26.5).fair, at(26.5).crossed], [page.fair, undefined]);
    assert.equal(at(19.5).fair!.over, 0.85);
  });

  it("keeps every goblin and demon number apart", () => {
    const a = line("compare", { id: "pp_2", tier: "goblin", line: 22.5 });
    const b = line("compare", { id: "pp_3", tier: "goblin", line: 20.5 });
    const c = line("compare", { id: "pp_4", tier: "demon", line: 31.5 });
    const std = line("compare");
    assert.equal(mergeLines([[a, b, c, std]]).length, 4);
  });

  it("matches players and stats across spellings", () => {
    const paid = line("compare", { player: "Nikola Jokić" });
    const free = sheetLine(sheetRow({ player: "Nikola Jokic" }), sheet([]), BE, NOW);
    assert.equal(mergeLines([[paid], [free]]).length, 1);
  });
});

describe("board: games", () => {
  it("groups both teams' lines into one game, soonest first", () => {
    const lines = [
      line("compare", { id: "a", team: "PHI", opponent: "ORL" }),
      line("compare", { id: "b", player: "Paolo Banchero", team: "ORL", opponent: "PHI", startsAt: "2026-12-15T00:10:00.000Z" }),
      line("compare", { id: "c", player: "Jayson Tatum", team: "BOS", opponent: "WAS", startsAt: "2026-12-15T00:30:00.000Z" }),
      line("compare", { id: "d", player: "LaMelo Ball", team: "CHA", opponent: "TOR", startsAt: "2026-12-14T23:00:00.000Z" }),
    ];
    const games = groupGames(lines, NOW);
    assert.deepEqual(games.map((g) => g.label), ["CHA vs TOR", "ORL vs PHI", "BOS vs WAS"]);
    const orl = games[1]!;
    assert.equal(orl.lines.length, 2);
    assert.equal(orl.startsAt, SEVEN);
    assert.equal(orl.started, false);
    assert.deepEqual(sourceCounts(orl.lines), { compare: 2, slot: 0, sheet: 0 });
  });

  it("splits the same two teams playing on different days", () => {
    const lines = [
      line("compare", { id: "a" }),
      line("compare", { id: "b", startsAt: "2026-12-17T00:00:00.000Z" }),
    ];
    assert.equal(groupGames(lines, NOW).length, 2);
  });

  it("keeps a game together when only some of its players' teams are known, or none", () => {
    const lost = (id: string, player: string, game: PropRow["game"]) => line("compare", { id, player, team: null, opponent: null, game });
    const games = groupGames(
      [
        line("compare", { id: "a", team: "PHI", opponent: "ORL" }),
        lost("b", "Paolo Banchero", { id: "g1", teams: ["ORL", "PHI"] }),
        lost("c", "Dee", { id: "g2", teams: null }),
        lost("d", "Cat", { id: "g2", teams: null }),
        lost("e", "Eve", { id: "g3", teams: null }),
      ],
      NOW,
    );
    assert.deepEqual(games.map((g) => [g.label, g.lines.length]), [["Cat's game", 2], ["Eve", 1], ["ORL vs PHI", 2]]);
  });

  it("pairs tennis players by name", () => {
    const a = line("compare", { id: "a", league: "TENNIS", player: "Mia Ristic", team: "Mia Ristic", opponent: "Polina Iatcenko" });
    const b = line("compare", { id: "b", league: "TENNIS", player: "Polina Iatcenko", team: "Polina Iatcenko", opponent: "Mia Ristic" });
    const games = groupGames([a, b], NOW);
    assert.equal(games.length, 1);
    assert.equal(games[0]!.label, "Mia Ristic vs Polina Iatcenko");
  });
});

describe("board: loading by game time", () => {
  const at = (team: string, opp: string, startsAt: string) =>
    line("sheet", { id: `${team}`, player: `${team} player`, team, opponent: opp, startsAt });

  it("asks for lines from 5 minutes before the start to 15 after", () => {
    assert.deepEqual(slotWindow(SEVEN), { from: "2026-12-14T23:55:00.000Z", to: "2026-12-15T00:15:00.000Z" });
    assert.equal(slotWindow("not a time"), null);
  });

  it("puts games starting together in one read, and skips games under way", () => {
    const games = groupGames(
      [
        at("PHI", "ORL", SEVEN),
        at("CHA", "TOR", SEVEN),
        at("BKN", "DET", "2026-12-15T00:00:00.000Z"),
        at("BOS", "WAS", "2026-12-15T00:30:00.000Z"),
        at("LAL", "NOP", "2026-12-14T19:30:00.000Z"),
      ],
      NOW,
    );
    const slots = slotsOf(games);
    assert.deepEqual(
      slots.map((s) => [s.startsAt, s.games.length]),
      [
        [SEVEN, 3],
        ["2026-12-15T00:30:00.000Z", 1],
      ],
    );
  });

  it("counts how many of a read's lines are each game's", () => {
    const games = groupGames([at("PHI", "ORL", SEVEN), at("BKN", "DET", SEVEN), at("CHA", "TOR", SEVEN)], NOW);
    const rows = [
      propRow({ id: "o1" }),
      propRow({ id: "o2", player: "Paolo Banchero", team: "ORL", opponent: "PHI" }),
      propRow({ id: "o3", stat: "Assists" }),
      propRow({ id: "d1", player: "Cade Cunningham", team: "DET", opponent: "BKN" }),
    ];
    const read: SlotRead = { startsAt: SEVEN, ...slotWindow(SEVEN)!, fetchedAt: "2026-12-14T19:59:00.000Z", asOf: null, pages: 1, nextCursor: "c2", rows };
    const by = new Map(games.map((g) => [g.label, loadedFor(g, read)]));
    assert.equal(by.get("ORL vs PHI"), 3);
    assert.equal(by.get("BKN vs DET"), 1);
    assert.equal(by.get("CHA vs TOR"), 0);
  });

  it("finds the saved read covering a game, lines listed 10 minutes late included", () => {
    const [game] = groupGames([at("PHI", "ORL", "2026-12-15T00:10:00.000Z")], NOW);
    const read: SlotRead = {
      startsAt: SEVEN,
      ...slotWindow(SEVEN)!,
      fetchedAt: "2026-12-14T19:59:00.000Z",
      asOf: null,
      pages: 1,
      nextCursor: null,
      rows: [],
    };
    assert.equal(readFor(game!, [read]), read);
    const [later] = groupGames([at("BOS", "WAS", "2026-12-15T00:30:00.000Z")], NOW);
    assert.equal(readFor(later!, [read]), null);
  });
});

describe("board: loaded lines as picks", () => {
  it("dates each line by the oldest price behind its chance, the page's time only for prices that don't say", () => {
    const at = (quotes: Quote[], times: Record<string, string>) => quotes.map((q) => ({ ...q, confirmedAt: times[q.book] }));
    const quotes = propRow().quotes;
    const a = line("slot", { id: "a", quotes: at(quotes, { fanduel: "2026-12-14T19:40:00.000Z", novig: "2026-12-14T19:10:00.000Z" }) });
    // FanDuel's price here is too old to count, so it doesn't date the line either.
    const b = line("slot", { id: "b", player: "Joel Embiid", quotes: at(quotes, { fanduel: "2026-12-14T12:00:00.000Z", novig: "2026-12-14T19:20:00.000Z" }) });
    const c = line("compare", { id: "c", player: "Paul George" });
    const out = candidatesFromBoard([a, b, c], "2026-12-14T18:00:00.000Z", new Map());
    const of = (id: string) => [...new Set(out.filter((x) => x.rowId === id).map((x) => x.pricesAsOf))];
    assert.deepEqual(of("a"), ["2026-12-14T19:10:00.000Z"]);
    assert.deepEqual(of("b"), ["2026-12-14T19:20:00.000Z"]);
    assert.deepEqual(of("c"), ["2026-12-14T18:00:00.000Z"]);
    assert.equal(pricedAt(a), "2026-12-14T19:10:00.000Z");
    assert.equal(pricedAt(sheetLine(sheetRow(), sheet([]), BE, NOW)), "2026-12-14T19:45:00.000Z");
  });
});

describe("board: lines PrizePicks hasn't moved", () => {
  const at28 = [quote("fanduel", "over", 28.5, -110), quote("fanduel", "under", 28.5, -110), quote("novig", "over", 28.5, -105), quote("novig", "under", 28.5, -105)];

  it("flags the side the books have moved past, on standard lines still to start", () => {
    const behind = lineBehind(line("slot", { quotes: at28, opened: { from: 26.5, to: 28.5, over: 0.5, now: 0.57 } }))!;
    assert.deepEqual([behind.side, behind.kind, behind.from, behind.number], ["over", "number", 26.5, 28.5]);
    // At the books' own number there's nothing to flag.
    assert.equal(lineBehind(line("compare")), null);
    // A goblin sits below the books' number on purpose.
    assert.equal(lineBehind(line("slot", { quotes: at28, tier: "goblin", line: 20.5 })), null);
    assert.equal(lineBehind(line("slot", { quotes: at28, startsAt: "2026-12-14T19:00:00.000Z" })), null);
  });

  it("flags a cheat-sheet line the server priced from another number", () => {
    const r = sheetRow({ fair: 0.6, basis: "books", counted: 0.59, se: 0.06, extra: { fair: 0.6, books: ["draftkings", "caesars"], asOf: SEVEN, number: 28.5, moved: true, opened: null } });
    const behind = lineBehind(sheetLine(r, sheet([r]), BE, NOW))!;
    assert.deepEqual([behind.kind, behind.from, behind.number], ["number", null, 28.5]);
    // The number is newer than their prices, so they haven't moved past it: it moved past them.
    const early = sheetLine({ ...r, early: true, since: SEVEN }, sheet([r]), BE, NOW);
    assert.deepEqual([lineBehind(early), early.row.early, early.row.since], [null, true, SEVEN]);
    // So its edge doesn't count yet either. One that doesn't look good on them keeps its own.
    assert.ok(sureEdge(sheetLine(r, sheet([r]), BE, NOW))! > 0);
    assert.equal(sureEdge(early), null);
    assert.ok(sureEdge(sheetLine({ ...r, fair: 0.51, counted: 0.505, early: true, since: SEVEN }, sheet([r]), BE, NOW))! < 0);
    // Nothing to compare with when only the sheet prices it.
    assert.equal(lineBehind(sheetLine(sheetRow(), sheet([]), BE, NOW)), null);
  });
});
