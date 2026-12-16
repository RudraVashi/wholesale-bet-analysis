import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bothHit } from "@/lib/mvn";
import { findPairs, priceIdea, type PairLeg } from "@/lib/pairs";
import { gameKey } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

const START = "2026-12-15T01:15:00Z";
const leg = (player: string, team: string, opponent: string, stat: string, fair: number, side: "over" | "under" = "over", league = "NFL"): PairLeg => ({
  key: `${player}|${stat}|${side}`,
  league,
  player,
  team,
  opponent,
  startsAt: START,
  stat,
  side,
  line: 50.5,
  fair,
  gameKey: gameKey(team, opponent, START, player),
});

describe("same-game pairs", () => {
  it("prices opponents as a 2-pick Power and teammates with a pick from another game", () => {
    const qb = leg("Q", "KC", "BUF", "Pass Yards", 0.56);
    const wr = leg("W", "KC", "BUF", "Receiving Yards", 0.55);
    const other = leg("O", "DAL", "PHI", "Rush Yards", 0.6);
    const idea = priceIdea(qb, wr, "teammates", 0.2, other, FALLBACK_PAYOUTS)!;
    assert.equal(idea.entry.picks, 3);
    assert.ok(Math.abs(idea.pAll - bothHit(0.56, 0.55, 0.2) * 0.6) < 1e-12);
    assert.ok(Math.abs(idea.ev - (idea.pAll * 6 - 1)) < 1e-12);
    assert.equal(priceIdea(qb, wr, "teammates", 0.2, null, FALLBACK_PAYOUTS), null);
    const opp = priceIdea(qb, leg("D", "BUF", "KC", "Receiving Yards", 0.55), "opponents", 0.1, null, FALLBACK_PAYOUTS)!;
    assert.equal(opp.entry.picks, 2);
    assert.ok(Math.abs(opp.worthAt - 1 / opp.pAll) < 1e-12);
    // Legs with a counted chance are priced with it.
    const counted = priceIdea({ ...qb, counted: 0.55 }, { ...wr, counted: 0.54 }, "teammates", 0.2, { ...other, counted: 0.59 }, FALLBACK_PAYOUTS)!;
    assert.ok(Math.abs(counted.pAll - bothHit(0.55, 0.54, 0.2) * 0.59) < 1e-12);
    assert.ok(Math.abs(counted.unrelated - 0.55 * 0.54) < 1e-12);
  });

  it("finds a quarterback with his receiver, both More, and skips pairs that pull apart", () => {
    const ideas = findPairs(
      [
        leg("Q", "KC", "BUF", "Pass Yards", 0.56),
        leg("W", "KC", "BUF", "Receiving Yards", 0.55),
        leg("W", "KC", "BUF", "Receiving Yards", 0.45, "under"),
        leg("O", "DAL", "PHI", "Rush Yards", 0.6),
      ],
      FALLBACK_PAYOUTS,
    );
    assert.equal(ideas.length, 1);
    assert.equal(ideas[0]!.relation, "teammates");
    assert.equal(ideas[0]!.b.side, "over");
    assert.ok(ideas[0]!.both > ideas[0]!.unrelated);
    assert.equal(ideas[0]!.third?.player, "O");
  });

  it("leaves out one player's two stats unless asked", () => {
    const cands = [leg("Q", "KC", "BUF", "Pass Yards", 0.56), leg("Q", "KC", "BUF", "Pass Attempts", 0.55), leg("O", "DAL", "PHI", "Rush Yards", 0.6)];
    assert.equal(findPairs(cands, FALLBACK_PAYOUTS).length, 0);
    assert.equal(findPairs(cands, FALLBACK_PAYOUTS, { relations: ["same"] })[0]?.relation, "same");
  });
});
