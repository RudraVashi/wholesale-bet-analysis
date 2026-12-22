/**
 * Every idea tried on the way the desk prices and picks, the ones that failed included. Without that count
 * there's no telling whether the best result is real: try enough ideas and one looks good by luck. Shown on
 * the Track record page. Add to it with every test, whichever way it comes out.
 */
export interface Tested {
  idea: string;
  found: string;
  kept: boolean;
  /** When, and on what. */
  on: string;
}

export const TESTED: Tested[] = [
  { idea: "Four sportsbooks before a pick counts", found: "What four or more agreed on came true. Good-looking lines from one or two books hit 51 in 100 (828 of them), and needed 55.", kept: true, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Count one book's early price for less", found: "Six hours ahead it kept 67% of its lean, where two books' kept 94%. Held up on games kept aside for the test.", kept: true, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Trust a good number for 15 minutes", found: "Half of PrizePicks' good numbers were gone within 20 minutes, against 9 in 100 of the rest.", kept: true, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Ask for a point more than break-even", found: "Good picks were worth about a point less by the start than they looked.", kept: true, on: "Dec 21, 2026: 303 NBA games and the desk's first 34 picks" },
  { idea: "Count tennis for more than its prices say", found: "At four autumn events the likelier side hit 58 in 100 where the prices said 52. At the US Open it hit 49. That was luck.", kept: false, on: "Dec 21, 2026: 838 matches" },
  { idea: "Take More on a tennis player's games won", found: "Hit 59 in 100 in the autumn and 53 at the US Open, where the prices said 50. Not enough to count on.", kept: false, on: "Dec 21, 2026: 838 matches" },
  { idea: "Lean toward Less", found: "Less hit 2.2 points more than priced through November, then 1.0 in December, and picks chosen for it hit 48 in 100.", kept: false, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Correct the free list's goblins and demons", found: "It splits a sportsbook's margin evenly, so its favorites came out a tenth short of the closing prices.", kept: true, on: "Dec 21, 2026: 1,610 lines" },
  { idea: "Let PrizePicks' own page buy more lines", found: "Pages promised 10 good picks and held 2, so the desk learned to expect half.", kept: true, on: "Dec 16, 2026: 273 lines" },
  { idea: "Move a price to PrizePicks' number", found: "Prices moved from another number said 62.5 and hit 62.7.", kept: true, on: "Dec 15, 2026: 182 games" },
  { idea: "Read lopsided prices off the Less side", found: "The usual way said 75.6 and hit 65.3. The Less price said 63.9.", kept: true, on: "Dec 15, 2026: 2,238 props" },
  { idea: "Take a quarter of the free list's lean", found: "Its best lines said 55.6 and closed at 51.1.", kept: true, on: "Dec 15, 2026: 172 lines" },
  { idea: "Add the player's history to the price", found: "It added nothing: the price already knows.", kept: false, on: "Dec 15, 2026: 10,000 props" },
  { idea: "Weigh some sportsbooks more than others", found: "No set of weights did better than the one in Settings.", kept: false, on: "Dec 15, 2026: 10,000 props" },
  { idea: "Follow a price that's on the move", found: "Once it had moved, it was right. Going further than it had gone didn't help.", kept: false, on: "Dec 15, 2026: 10,000 props" },
  { idea: "Ride streaks", found: "Players on a run did what they usually do.", kept: false, on: "Checked again every week: see Streaks" },
  { idea: "Average Polymarket in", found: "Almost nobody trades player props there, and its prices sat 5.8 points off.", kept: false, on: "Dec 16, 2026: 72 prices" },
];
