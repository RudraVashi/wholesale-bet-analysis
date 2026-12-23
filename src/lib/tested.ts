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
  { idea: "Look for picks on Dabble", found: "It sets its own price on every pick, and those are off more often than the other apps': 22 of 883 lines were good enough at noon. The sportsbooks' evening prices still backed 53 of 61 sides looked at again. Of that night's 33 good picks 17 hit, where the desk said 14: too few to prove anything.", kept: true, on: "Dec 22, 2026: one day, 3 sports" },
  { idea: "Put any pick that pays enough in an entry at another app", found: "Goal scorers at 16 in 100 took over Dabble's list, and three of those hit once in 60 tries. Now a pick has to hit 40 in 100, and of two entries that make as much the likelier one comes first.", kept: false, on: "Dec 22, 2026: one day, 3 sports" },
  { idea: "Go for three picks before two or four", found: "Each has to hit 55 in 100 there, against 58 in a 2-pick and 56 in a 4-pick, since the third one doubles the payout. The desk mostly did already: of 21 entries on past nights 18 were 3-picks and none a pair. It now takes three unless another size is a quarter better.", kept: true, on: "Dec 22, 2026: 13 NBA nights" },
  { idea: "Look every three minutes all day", found: "Two in three good numbers first show up more than 100 minutes before the game. That finds 9.4 a night where the old times found 7, and the free allowance covers it on all but the busiest days.", kept: true, on: "Dec 22, 2026: 326 NBA games" },
  { idea: "Put a quarterback's completions with his receiver's catches", found: "Both More or both Less hit 32 in 100, where 25 would if they had nothing to do with each other. PrizePicks may pay less for them and doesn't say how much, so the desk doesn't suggest it yet.", kept: false, on: "Dec 22, 2026: 44 NFL games" },
  { idea: "Look at PrizePicks' numbers no sportsbook has", found: "Other apps price most of those, and nearly all as coin flips.", kept: false, on: "Dec 22, 2026: one evening, 3 sports" },
  { idea: "Play the picks that come closest", found: "A pair of them gets back about 83 cents on the dollar at PrizePicks, and 90 at Underdog where it has the same number.", kept: false, on: "Dec 22, 2026: one evening, 3 sports" },
  { idea: "Stop trimming the chance when four or more sportsbooks agree", found: "To be careful the desk counts a little less than they say. Their own chance was nearer what happened in all three sets of games, about a point on good-looking numbers. That came to 2.7 where 3 was asked for beforehand, so it waits, and the desk adds each night's games to the count.", kept: false, on: "Dec 22, 2026: 487 games, 3 sports" },
  { idea: "Only count a number three sportsbooks hang themselves", found: "It would leave out 4 in 5 good-looking numbers, and those were no worse: priced from the numbers around them they said 58.9 and hit 60.1. Numbers three or more did hang said 58.4 and hit 58.8.", kept: false, on: "Dec 22, 2026: 317 games, 3 sports" },
  { idea: "Be more careful with whole numbers", found: "No need. They said 54.3 and hit 54.9, and half numbers 55.4 and 56.0.", kept: false, on: "Dec 22, 2026: 317 games, 3 sports" },
  { idea: "Go by the middle sportsbook instead of an average", found: "The two are half a point apart and did equally well.", kept: false, on: "Dec 22, 2026: 317 games, 3 sports" },
  { idea: "Check the discount sums against what sportsbooks charge for the lowered number", found: "They agreed within a point. Numbers lowered by 15 to 22% came to 65 in 100 in the NBA and 60 in the NFL, and the sportsbooks' own prices for them said 66 and 61.", kept: true, on: "Dec 22, 2026: one day's NBA and NFL prices" },
  { idea: "Look for picks on Underdog and Sleeper", found: "Their numbers sit about where the sportsbooks' do: of 1,791 lines at midday 1 was good enough. Where a pick looks easy they pay less for it. Kept, because it's free and the desk keeps score.", kept: true, on: "Dec 22, 2026: one midday, 3 sports" },
  { idea: "Take a betting exchange's price at face value", found: "Two exchanges with wide gaps between buying and selling made 49 Underdog lines look good that weren't. The desk now uses the middle of the gap, and nothing when it's wider than 10 points.", kept: false, on: "Dec 22, 2026: one day's NFL lines" },
  { idea: "Judge PrizePicks' discounted numbers", found: "Normal numbers of 14.5 or more, lowered by 15, 20 and 25%, said 67, 72 and 78 and hit 66, 71 and 76, where a pick needs 58. The desk counts them 2 lower than they say.", kept: true, on: "Dec 22, 2026: 424 NBA games, 9,318 lines" },
  { idea: "Look at every line every two minutes", found: "It would have seen 252 good lines where the desk's reads find 34 to 47. Half were gone within 6 minutes, and 106 were still good after 5. The free allowance doesn't stretch to it.", kept: false, on: "Dec 22, 2026: 326 NBA games" },
  { idea: "Ask for less where an app pays more", found: "Twice as many lines looked good. They said 55.2, and the closing prices of four or more sportsbooks put them at 54.2, so the point more stays.", kept: false, on: "Dec 22, 2026: 78 NBA games" },
  { idea: "Read each game's prices when PrizePicks' board is read", found: "Half of the NBA lines in their last hour and a half had no price that still counted, so they could only be skips. By each game's own clock, on the same free allowance, it finds 45 good lines where it found 36, worth as much by the start.", kept: true, on: "Dec 22, 2026: 326 NBA games" },
  { idea: "Read Pinnacle right after PrizePicks' board", found: "81 in 100 games had a Pinnacle price when the board was read, where 44 did before.", kept: true, on: "Dec 22, 2026: 49 nights" },
  { idea: "Read every game three times in its last 80 minutes", found: "It looked better in the last hour. Over the whole evening it found fewer good lines with a page open, 36 where there had been 44.", kept: false, on: "Dec 22, 2026: 326 NBA games" },
  { idea: "Have an open page leave a read of the board for every later start", found: "It found 280 good-looking lines, and 282 without.", kept: false, on: "Dec 22, 2026: 326 NBA games" },
  { idea: "Take four sportsbooks' prices as they are", found: "On PrizePicks' numbers four or more said 51.4 and hit 51.3 (4,002 lines). One to three said 52.3 and hit 45.5 (191). At the sportsbooks' own numbers the lines four or more liked said 58.8 and hit 58.9 (4,767).", kept: true, on: "Dec 22, 2026: 292 NBA games" },
  { idea: "Wait for the last minute", found: "PrizePicks has caught up by then: of 4,001 lines priced by four or more sportsbooks, 2 were still good.", kept: false, on: "Dec 22, 2026: 69 NBA games" },
  { idea: "Lean toward Less, on last season's games too", found: "Players did go over less often than priced: by 1.8 points where one or two sportsbooks had the line, by 1.3 with four or more. The second is short of the proof asked for beforehand, and picks came out no better (59.1 for 58.9).", kept: false, on: "Dec 22, 2026: 988 NBA games" },
  { idea: "Make up for players who leave early", found: "PrizePicks takes a pick off when an NBA player leaves in the first half. That was 1 line in 100, worth half a point to More, which costs too much to begin with.", kept: false, on: "Dec 22, 2026: 424 NBA games" },
  { idea: "Skip good lines that turn up late", found: "In the last hour they said 54.8 and hit 51.7. That's within luck, and it got no worse toward the start.", kept: false, on: "Dec 22, 2026: 412 NBA games" },
  { idea: "Follow the sportsbook that moved last", found: "It knew no more than the other one.", kept: false, on: "Dec 22, 2026: 424 NBA games" },
  { idea: "Count Pinnacle for less", found: "Against BetMGM it earned 64 to 75% of the say. It gets 75.", kept: false, on: "Dec 22, 2026: 424 NBA games" },
  { idea: "Make a number newer than the prices wait", found: "By half-hour-old prices, good-looking lines hit 51 in 100 (1,731 of them) where PrizePicks had changed the number since, and 54 (619) where it hadn't. By new prices 3 in 10 of the first kind were still good.", kept: true, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Give a new number a few minutes to settle", found: "No need. Good-looking lines priced a minute after the change said 56.3 and were worth 55.9 by the start (129 of them). Waiting longer made them no better.", kept: false, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Take PrizePicks' own changes as a hint", found: "The side it moved away from hit 52 in 100 (5,192 lines), just as the sportsbooks' prices said.", kept: false, on: "Dec 21, 2026: 424 NBA games" },
  { idea: "Take the sportsbooks' margin out another way", found: "On normal lines every way said the same.", kept: false, on: "Dec 21, 2026: 10,110 props" },
  { idea: "Push an average of sportsbooks further from 50", found: "Books that agree may each know something the others don't, so some push their average out. The best push was 1.2 times, give or take 0.3: nothing to go by.", kept: false, on: "Dec 21, 2026: 10,110 props" },
  { idea: "Add Kalshi's player props", found: "Its terms don't allow its prices to be used for this.", kept: false, on: "Dec 21, 2026" },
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
