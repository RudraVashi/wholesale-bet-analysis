/**
 * The desk's words, each in a sentence or two anyone can follow. One list for the tap-for-meaning
 * pop-ups and the "What the words mean" page, so they can't drift apart. Pure and client-safe.
 */

export interface GlossaryEntry {
  term: string;
  /** Short enough for a pop-up. */
  def: string;
  /** Detail for the page only: how the desk works it out. */
  more?: string;
}

export const GLOSSARY = {
  // On PrizePicks
  pick: {
    term: "Pick (or leg)",
    def: "One player, one stat, More or Less. An entry is two to six picks played together.",
  },
  line: {
    term: "Line",
    def: "The number a pick is judged against. More than 22.5 points needs 23; Less than 22.5 needs 22 or fewer.",
    more: "A whole number can be hit exactly. That's a tie: the pick comes out and the entry pays as a smaller one.",
  },
  power: {
    term: "Power Play",
    def: "Every pick has to hit. It pays the most, and one miss loses the whole entry.",
  },
  flex: {
    term: "Flex Play",
    def: "Pays less than a Power Play when everything hits, but still pays something when one pick misses (two on the bigger ones).",
  },
  altLines: {
    term: "Goblins and demons",
    def: "A goblin is an easier number that pays less. A demon is a harder one that pays more. Both are More only.",
    more: "PrizePicks doesn't publish what they pay, so the desk shows how often each hits and what your picks would have to pay together.",
  },
  discount: {
    term: "Discount (Flash Sale, Taco)",
    def: "PrizePicks lowers one player's number for a few hours, so More hits far more often. It says these pay the same as usual, but check: its payout rules say a discount can change that.",
    more: "A goblin is an easier number too, but it pays less. In the NBA, NFL, NHL and college football the desk finds discounts by itself; for any other, look the player up and type in the number your app shows. Each one goes in one entry, usually up to a small amount.",
  },
  adjusted: {
    term: "Odds-adjusted",
    def: "PrizePicks may pay less than its normal rate on this pick. Check the payout the app shows before you play it.",
  },
  noShow: {
    term: "Doesn't play (DNP)",
    def: "If a player never takes the field, PrizePicks takes the pick out and pays the entry as the next size down.",
    more: "A 5-pick Flex pays as a 4-pick Flex, any 3-pick as a 2-pick Power, and a 2-pick is refunded. The slip checks the injury report before you play.",
  },
  // Is a pick any good?
  fair: {
    term: "Fair chance",
    def: "How often this should really hit, going by sportsbooks' prices with their cut taken out. 60% means 6 times in 10.",
    more: "It's an average across books that price both sides, with sharper books counting more. A book being judged is left out of its own average. Exchanges use the middle of the buy and sell price.",
  },
  counted: {
    term: "Counted chance",
    def: "The fair chance, marked down a little when few sportsbooks price the pick or they disagree. The desk ranks and judges picks by this one.",
    more: "A pick only the free cheat sheet prices keeps about a quarter of its lean, because the sheet's chances have run high.",
  },
  breakEven: {
    term: "Break-even",
    def: "How often each pick has to hit for the entry to come out even over time. On a 2-pick Power Play that's 57.7%.",
    more: "It's about 54.2% on 5 and 6-pick Flex Plays. Below it an entry loses money in the long run, even if it wins tonight.",
  },
  edge: {
    term: "Edge",
    def: "How far a pick's chance is above (or below) what it needs. +3 points means it hits 3 times in 100 more often than break-even.",
  },
  ev: {
    term: "EV (expected value)",
    def: "What you'd make per $1 on average if you could play this over and over. +5% is 5 cents a dollar; minus means it loses money over time.",
  },
  payout: {
    term: "Worth it at",
    def: "The smallest payout that makes these picks worth playing. If the app shows less, skip it.",
  },
  hold: {
    term: "Sportsbook's cut (vig, hold)",
    def: "The profit built into a sportsbook's prices. Both sides add up to more than 100%, and the extra is its cut.",
    more: "The desk takes it out to get a fair chance. Books hide more of it on the long shot, so more comes off that side. Past 8 to 10% it reads the chance off the Less price.",
  },
  odds: {
    term: "Odds like −110 or +150",
    def: "−110 means risk $110 to win $100. +150 means risk $100 to win $150. Bigger minus numbers are likelier to win and pay less.",
  },
  confidence: {
    term: "Confidence",
    def: "How much the price can be trusted: high with three or more sportsbooks, medium with two, low with one or with only the free cheat sheet.",
    more: "A price moved far from another number, or read between two, drops a level.",
  },
  moved: {
    term: "Moved price",
    def: "No sportsbook has PrizePicks' exact number, so the desk works the chance out from the number they do have.",
    more: "It uses how far players usually land from their average in that stat. On finished NBA, NFL and NHL games, moved prices came true as often as they said.",
  },
  behind: {
    term: "PrizePicks behind",
    def: "The sportsbooks have changed their number and PrizePicks hasn't yet. It can be a good pick, but only until PrizePicks catches up, so check the app.",
  },
  stale: {
    term: "Old price",
    def: "A price nobody has confirmed lately. The desk leaves it out and marks it, and never shows it as fresh.",
  },
  lean: {
    term: "Lean",
    def: "The closest pick on a day when nothing is good enough. It isn't a pick to play.",
  },
  correlation: {
    term: "Same-game link (correlation)",
    def: "Picks from one game tend to win or lose together. Two that go together are worth more than they look; two that pull apart are worth less.",
    more: "The desk measures it from past box scores, and says so when it can't.",
  },
  // How much
  bankroll: {
    term: "Bankroll (budget)",
    def: "Money set aside for betting that you can afford to lose. Suggested amounts are small slices of it.",
  },
  kelly: {
    term: "Kelly (bet size)",
    def: "A rule for how much to bet: more when the edge is bigger, nothing when there isn't one. The desk uses a quarter of it, to be careful.",
    more: "Full Kelly grows a bankroll fastest only if the chances are exactly right, and they never are. Every bet is also capped in Settings.",
  },
  exposure: {
    term: "Money in play",
    def: "What you've bet on games that haven't finished.",
  },
  // Bets on games
  moneyline: { term: "Moneyline", def: "A bet on who wins, whatever the score." },
  spread: {
    term: "Spread",
    def: "A bet on the winning margin. −8.5 means that team has to win by 9 or more. +8.5 means they can win, or lose by 8 or fewer.",
  },
  total: { term: "Total (over/under)", def: "A bet on both teams' points added together, over or under a number." },
  combo: {
    term: "Combo (parlay)",
    def: "Several bets in one: all have to win. The chances multiply, so five bets that each win 6 times in 10 all win about 8 times in 100.",
    more: "Each app takes a small cut on every bet in it, and those multiply too. That's why big combo payouts rarely beat the odds.",
  },
  fairPayout: {
    term: "Fair payout",
    def: "What a bet would pay if nobody took a cut. If your app pays more than this, the bet is in your favor.",
  },
  // How you're doing
  expected: {
    term: "Expected profit",
    def: "What your bets should have made on average, going by the chances when you placed them.",
  },
  luck: {
    term: "Luck (variance)",
    def: "The gap between what you made and what you'd expect. It's large for a long time: it takes hundreds of bets before profit tells you much.",
  },
  clv: {
    term: "Beat the close (CLV)",
    def: "Whether you got a better price than the last one before the game started. Doing that often is the best early sign your picks are good.",
  },
  roi: { term: "ROI (return)", def: "Profit as a share of the money you bet. +5% means $5 made for every $100 bet." },
} satisfies Record<string, GlossaryEntry>;

export type TermId = keyof typeof GLOSSARY;

export const GLOSSARY_SECTIONS: { title: string; ids: TermId[] }[] = [
  { title: "On PrizePicks", ids: ["pick", "line", "power", "flex", "altLines", "discount", "adjusted", "noShow"] },
  { title: "Is a pick any good?", ids: ["fair", "counted", "breakEven", "edge", "ev", "payout", "confidence", "behind", "moved", "stale", "lean", "hold", "odds", "correlation"] },
  { title: "How much to bet", ids: ["bankroll", "kelly", "exposure"] },
  { title: "Bets on games", ids: ["moneyline", "spread", "total", "combo", "fairPayout"] },
  { title: "How you're doing", ids: ["expected", "luck", "clv", "roi"] },
];

/** An entry by id, with its optional fields visible to TypeScript. */
export const glossary = (id: TermId): GlossaryEntry => GLOSSARY[id];
