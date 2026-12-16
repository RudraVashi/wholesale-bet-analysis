import { Card, CardBody, CardHeader } from "@/components/ui/card";

const SECTIONS: { title: string; rows: [string, string][] }[] = [
  {
    title: "Pricing",
    rows: [
      ["Implied probability", "What a price says the chance is: 1 ÷ decimal odds. −110 implies 52.4%."],
      ["Vig / hold", "The book's margin. Both sides' implied probabilities add up to more than 100%; the excess is the hold."],
      ["De-vig", "Strip the hold out of a two-sided market to get a fair probability. Power de-vig loads more of the margin onto the longshot, which matches how books price props. When the hold is over 8 to 10% (0.5 threes, for one) the books have padded the More side, so the desk reads the chance off the Less price instead."],
      ["Fair value", "Our estimate of the true probability: a weighted consensus of de-vigged venues that quote both sides. Exchanges use the bid/ask midpoint."],
      ["Exact vs moved", "Exact: a venue hangs PrizePicks' own number. Moved: none does, so the desk finds the average their price implies and reads the chance at PrizePicks' number off how far players usually land from it. On finished NBA, NFL and NHL games moved prices came true as often as they said. For stats it hasn't tested, the desk only reads between two priced numbers."],
      ["Counted chance", "The market's chance less the noise in its prices: one book, or books far apart, count for a little less. Lines are ranked and judged by it. A line only the free cheat sheet prices keeps about a quarter of its lean, because the sheet's chances have run high."],
      ["PrizePicks behind", "The books have moved a player's number (or their price on it) and PrizePicks' line hasn't followed. The edge lasts only until it does, so check the app still shows the old number."],
      ["Leave-one-out", "When we price a bet at FanDuel, FanDuel's own price is left out of the fair value. A venue is never judged against itself."],
      ["Confidence", "High: three or more venues, or two including an exchange. Medium: two venues or one heavily weighted one. A price moved far, or read between two numbers, drops a level. A line only the free cheat sheet prices is always low."],
    ],
  },
  {
    title: "Edge and sizing",
    rows: [
      ["EV (expected value)", "Average profit per $1 if you made this bet forever at this price: fair probability × decimal odds − 1."],
      ["Break-even (PrizePicks)", "Every leg on an entry shares one payout, so each leg must hit more often than the entry's per-leg break-even: 57.7% for a 2-pick Power, about 54.2% for 5- and 6-pick Flex."],
      ["Edge (pts)", "Counted chance minus break-even, in percentage points. +3 pts on a 6-pick Flex means the leg hits 57.2% vs 54.2% needed."],
      ["Kelly", "The stake that maximizes long-run bankroll growth for a given edge. Full Kelly is far too aggressive when the fair value itself has error, so the desk defaults to ¼ Kelly and caps each bet."],
      ["Correlation", "Legs from the same game move together. Entry EV here assumes independent legs; same-game legs are flagged because the real number differs."],
      ["Goblin / demon", "Alternate PrizePicks lines below/above the standard one, with adjusted payouts PrizePicks does not publish. The desk shows their fair probability but no edge."],
    ],
  },
  {
    title: "Judging yourself",
    rows: [
      ["CLV (closing-line value)", "How your price compares with the fair price when the market closed. Beating the close consistently is the best evidence of a real edge, long before profit proves it."],
      ["Expected vs actual profit", "Expected profit is what your prices earned on paper. Actual minus expected is variance. Hundreds of bets are needed before actual profit means much."],
      ["Stale price", "A quote the source has not confirmed recently. Stale prices are excluded from fair value by default, and stale-looking PrizePicks lines are labelled, never shown as fresh."],
    ],
  },
];

export default function GlossaryPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold">Glossary</h1>
        <p className="text-[12.5px] text-[var(--fg-muted)]">How the desk prices things, in plain words.</p>
      </div>
      {SECTIONS.map((s) => (
        <Card key={s.title}>
          <CardHeader className="text-[13px] font-medium">{s.title}</CardHeader>
          <CardBody className="p-0">
            <dl className="divide-y divide-[var(--grid)]">
              {s.rows.map(([term, def]) => (
                <div key={term} className="grid gap-1 px-4 py-2.5 text-[13px] sm:grid-cols-[220px_1fr]">
                  <dt className="font-medium">{term}</dt>
                  <dd className="text-[var(--fg-muted)]">{def}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
