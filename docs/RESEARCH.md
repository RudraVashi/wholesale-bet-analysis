# How ideas for better picks are tested

Most ideas for better picks don't work, and the ones that don't look like they do about as often as not. This is how the
desk keeps from fooling itself. What was tried is in `src/lib/tested.ts` (shown on Track record): read it first, so
nothing is tested twice.

## What counts as proof

**Where the sportsbooks have a pick when its game starts** is the yardstick. Their closing prices are the best guess there
is, and four or more of them agreeing came true: in 214 NBA games that had no part in choosing that rule, lines they liked
said 58.8 and hit 58.7 (3,317 lines). A pick is good if they still have it above what it needs by then.

**Hits are far noisier.** One pick's result swings by half a win, its closing price by a few points. An edge of two points
shows in closing prices after tens of picks, and in hits after 1,500 to 2,000. Report both, decide by the first.

**A night's lines aren't separate tests.** They rise and fall with their games, so count errors by game
(`src/lib/evidence.ts`).

## The rules are locked

The rules in use are number 4, from December 22, 2026. They stay until 200 of their picks have been scored (`LOCK` in
`src/lib/ideas.ts`). Before that they changed every other day, and no version ever had enough picks to say whether it was
any good. A test pins what they are, and real evenings are gone over in every test run.

- **A fault may always be fixed.** A price read wrong, a line matched to the wrong player, an old number shown as new.
  Write down in the commit why it's a fault and not a change of mind.
- **A better idea runs beside them** instead (below).
- When the 200 are in: decide with the numbers on Track record, change what's to change in one go, raise `rules`, and
  start the count over.

## An idea about which picks to take

It goes in `IDEAS` in `src/lib/ideas.ts`: a name, why it might work, and a function that says whether it would play a line.
Every morning the desk goes over the night's saved prices as if each idea had been the rule, and Track record shows how it's
doing. Nobody sees its picks before it has passed.

The bar is set beforehand and the same for all (`BAR`), and goes by what picks were worth at the start:

- An idea that **leaves picks out** is held against the rules' first 200 picks. The ones it keeps have to be worth a point
  more than the ones it drops, and 2.4 errors clear of them, with at least 40 of each.
- An idea that **adds picks** needs 200 of them, worth more than the 55.0 a 3-pick takes, 2.4 errors clear.

It's settled once, by the picks that fill the bar, so looking every morning doesn't give a lucky week its chance. Nights
before the day an idea was written down don't count for it, since that's where it came from.

Don't add more than a few. Each one makes a lucky winner likelier, and the bar goes up with them.

## A question about how prices behave

For everything else (how fast numbers go, what a lopsided price means) use past games:

1. **Write down the question, the bar and which games**, before looking at any result.
2. Work it out on some games and **try it once on others** that were kept aside. A set that's been looked at is used up:
   another version of the same idea needs new games.
3. Look at the answer once. Close isn't a pass: the desk may be a point too careful with four sportsbooks or more, by 2.7
   errors where 3 was asked for, so it stays as it is and every night's games are added to the count.
4. **Put it in `src/lib/tested.ts` whichever way it came out**, with the numbers, the date and how many games.

Read `docs/DATA-SOURCES.md` before downloading anything. Research data stays outside the project: it was given for our own
use, and the project is public.

## What's known

| | |
|---|---|
| How many sportsbooks | Good-looking lines from one or two hit 51 in 100 (828 of them). From four or more they came true. |
| A number newer than the prices | Looked like 58.1 and was worth 53.4 (1,731 lines). By prices from a minute after the change it's fine. |
| How long good numbers last | 16, 29, 36, 45 and 54 in 100 are gone after 1, 2, 3, 5 and 10 minutes. By the start nearly all are. |
| Early prices | Six hours ahead one sportsbook's price keeps 67% of its lean, two keep 94%. |
| By the start | A good pick has lost about a point, which is why the desk asks for one more than break-even. |
| The free cheat sheet | Keeps about a quarter of its lean. |
| Polymarket on players | Almost nobody trades there. 5.8 points off, so it never counts. |
| Lopsided prices | Sportsbooks pad More. Read them off the Less side: said 63.9 where the usual way said 75.6, and hit 65.3. |
| A price moved to another number | Holds up: said 62.5, hit 62.7. |
| First-quarter points | A pass, not proof: 79 of 143. Needs FanDuel and BetRivers. |
| Tennis | 53 in 100 on 838 matches, where it needs 56. |
| Dabble | Sets its own prices, and those are off more often than other apps' numbers. A few weeks of real picks will tell. |
| Goblins and demons | PrizePicks prices them as the sportsbooks do. Nothing there. |
| Nothing in it | Hot streaks (71 of 139), a star being out, the time of day, a lean to Less, following a price on the move, weighing some sportsbooks more. |

## Traps that have caught us

- **A replay priced by two sportsbooks overstates its good picks** by about 5 in 100. Four or more, or don't trust it.
- **Players who sat out can look like a zero**, which makes Less look far too good. Join ESPN's box scores first.
- **An exchange with a wide gap** between what's bid and asked leans to Less by 3 to 5 points. Over 10 points it's left out.
- **Two players with one name**, and players nobody places on a team. Match by team as well, and give up rather than guess.
- **Whole numbers can tie.** A tie is neither a hit nor a miss.
- **NBA games are listed with two start times** ten minutes apart. Count the game once.
- **Made-up prices between two real reads** show how the reading works, never how good the picks are.
- **`next dev` is no measure of speed.** It traces everything. Time a built copy.
- **The desk's own promise was too rosy before**: a replay said an entry on 12 of 14 nights, and the first real nights went
  0 for 4. That's why everything is now scored from what was really on the board at that minute.

## Still open

- Whether the desk is a point too careful with four sportsbooks or more. `plainLesson` in `src/lib/learn.ts` counts it
  every night, and the idea "Take the sportsbooks' chance as it is" runs beside the rules.
- What Dabble really pays: the desk uses the normal table times each pick's own price, which no page of theirs confirms.
- What PrizePicks pays for a pair with a discounted pick in it. Its own pages disagree. The desk counts on the normal 3x.
- A quarterback's completions with his receiver's catches: both More or both Less hit 32 in 100, where 25 would. What
  PrizePicks takes off the payout for that isn't published, so it isn't suggested.
- Hockey from ParlayAPI hasn't been checked against PropLine: there were no games.
