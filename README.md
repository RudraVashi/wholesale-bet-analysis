# Edge Desk

A personal +EV desk for player props. It prices every PrizePicks line against the
de-vigged market (FanDuel, BetRivers, Novig, Kalshi), shows which
PrizePicks legs clear your entry's break-even, finds mispriced straight bets at
the books and exchanges, sizes everything with fractional Kelly, and tracks your
results by closing-line value.

It is a research tool. It places nothing, and nothing here is betting advice.

## Two views

A switch under **More** picks how the desk talks to you. Each device remembers its own choice. The slip, results
and settings behind the two are the same, so you can change over at any time.

**Simple** (the default) is for deciding what to play and what to skip. It says "58 times in 100" and "for every
$10 you'd get about $7.53 back", never EV, Kelly or de-vig:

| Page | What it tells you |
|------|-------------------|
| **Picks** | One answer for right now: what's worth playing, as a ticket with the buttons to open PrizePicks and to say "I played it", or that nothing is and when the desk looks again (see The check before games). A switch at the top shows the same for Underdog, Sleeper and Dabble, at what those pay (Settings has which of them you use). Below it, every pick by game with a label (Worth playing, Check the payout, Good in a 3-pick, Skip, May not play, Can't tell), the reason, and what the player did in the last 10 games. |
| **Good picks** | Every good pick of the day in one list, with the pick of the day marked: the ones to play now, the ones to check in the app first because PrizePicks has probably changed the number, and the ones that were good earlier with how they did, so a miss stays on it. A player gets one row, with their other good picks folded under it: those mostly hit or miss together. |
| **My slip** | The same ticket for picks of your own: whether they're worth playing together, what they pay, how often they hit, what $10 comes back as on average, and who to swap out. Builds a slip of 2 to 6 picks for you, and scores it once the games are over. |
| **Games** | How often each team should win, and the least your app has to pay for one bet, or several together, to be worth it. |
| **Results** | Whether you're up or down, each entry you've tapped "I played it" on, how the desk's daily pick has done, and **Is the desk any good?**: what its picks have proven so far, and what they haven't. |
| **Look up a player** | Every pick on a player or team, and what the desk makes of each. |
| **Goblins & demons** | How often each hits, and the least a set of them has to pay. |
| **How it works**, **What the words mean**, **Settings** | A two-minute guide, the glossary, and the settings that matter to everyone. |

**Analysis** is the full desk: every price, chance and edge, page by page below. Words with a dotted underline open
their meaning in place.

Both views read the same numbers (`src/lib/client/`), so they can't disagree: a label in Simple comes from the same
counted chance and break-even Analysis shows (`src/lib/plain.ts`), and a word's pop-up is its glossary entry
(`src/lib/glossary.ts`).

## How it prices

1. **Fair value from the market, not from form.** For each line, every venue that
   quotes both sides is de-vigged (power method by default; exchanges use the
   bid/ask midpoint, skipped when the spread is over 15¢). The results are combined
   with venue weights you control (Novig 3, FanDuel 2, Kalshi 1, BetRivers 0.75) in
   log-odds. With three or more books, one whose price sits far from
   the rest (a book that hasn't moved, a mismatched market) keeps less of its weight the
   further out it is, and the line's detail names it. One-sided and stale prices never set
   fair value. With the optional free keys, six sportsbooks and Pinnacle price the same
   lines (see Extra books below). Where they do, the free cheat sheet's own chance is
   ignored: on finished games it added nothing to theirs.
   **Lopsided prices** (a margin over 8%: 0.5 threes, goalscorers) are read off the Less
   side, because books pad More, the side people like to bet. On 2,238 graded props like
   that, at margins of 16 to 25%, the usual method said 75.6% and they hit 65.3%; the Less
   price said 63.9%.
   **Polymarket doesn't count on player props.** Almost nobody trades them there: its order
   books showed a 1¢ bid under an ask near the real price, so the middle of the two reads far
   too low, and even with the bid and ask 3 to 6¢ apart it sat 5 points below the other venues
   (Dec 2026). The cheat sheet averages that middle in, so its own chance isn't used on a goblin
   or demon with Polymarket among its sources, or on a standard line with nothing else. On 27
   NBA lines with Polymarket among them the sheet sat 5.8 points from the sportsbooks; on 10
   without it, 1.8. Polymarket's game winners do trade, and still count on Game lines.
   **Old prices don't count.** A price counts for a third of the time left before the game
   when its book was last seen offering it, between 30 minutes and 3 hours. A paid-page
   price is last seen when the page was fetched; an extra-book price, when it was read. Prices past that are listed in the line's detail as
   "too old to count" and are left out of fair value and straight bets alike, so a
   6-hour-old paid page no longer sets a line's chance hours later.
2. **Priced at PrizePicks' number.** Books often hang another number than PrizePicks. Their
   price still says what PrizePicks' number is worth: the desk finds the average that makes
   it right at theirs, then reads the chance at PrizePicks' off the stat's usual spread
   around that average. The spreads were fitted on the closing prices and final stats of 182
   finished NBA, NFL and NHL games (Nov 26 to Dec 14, 2026). On games held back from the fit,
   moved chances came true as priced: NBA said 62.5% and hit 61.8%, NFL 62.3% and 63.9%, NHL
   85.3% and 87.4%. A price counts for less the further it's moved. Stats without a tested
   spread (college, say) are read between the nearest priced numbers on either side, never
   past them. A switch in Settings keeps the desk to prices at the exact number.
3. **The counted chance.** PrizePicks sets standard lines near 50%, and the market agrees:
   across one day's 72 NBA standard lines its chance averaged 50.0%, give or take 1.7
   points. So when a line looks like it clears a 57.7% break-even, part of that is usually
   price noise, and picking the best-looking lines picks the ones whose prices erred
   upward. Each chance gets a noise estimate (how many books, how far apart, at PrizePicks'
   number or moved to it; books copy each other, so at most four count as independent), and
   the desk counts the expected true chance given that noise, with a heavy-tailed spread of
   true chances around 50%. Near the break-even that takes about half a point off one book's
   price, a fifth of a point off several that agree, and one to two points off a price
   moved from another number. The sizes come from 13,000 closing prices on graded props;
   lines at 57.7% or better there said 59.5% and hit 60.2%.
   **A line only the free cheat sheet prices keeps about a quarter of its lean** from 50%:
   58% counts as about 52%, so it can't clear a break-even on its own. The sheet lists the
   day's best-looking props, and across 172 NBA and NFL lines the books' closing prices kept
   23% of its lean. Goblins and demons aren't set near 50%, so their chance isn't discounted. The
   sheet splits a book's margin evenly between the sides, though, which sells favorites short, so
   its price on a goblin or demon is moved a tenth further from 50% (in log-odds; 1,610 closing
   prices, Dec 2026).
   **An early price loses some of its lean** by the time the game starts, and one book's loses the
   most: on PrizePicks' own lines in 303 NBA games it kept 67% from six hours ahead, where two that
   agreed kept 94%. The desk counts that off, less and less as the start gets closer (half of the
   loss is gone by about 3 hours out), and checked it on 121 later games it hadn't looked at.
   **A number newer than the prices waits.** When PrizePicks changes a number the sportsbooks have
   mostly moved theirs too, say because a star will only play part of the game, and prices from
   before don't show it. In 424 NBA games lines that looked good by prices half an hour old hit 51
   in 100 (1,731 of them) when PrizePicks had changed the number since, and 54 when it hadn't. So
   the prices from after a number went up are the ones that count, once four books have one (two in
   tennis and for first-quarter points). Until then the old ones count for half, the line can't be a good pick, and the desk
   reads that game again (see Extra books). PrizePicks' whole board says when each number went up;
   for a line it leaves out, that's when the desk first saw it.
   **A good pick takes four sportsbooks** (two in tennis and for first-quarter points). In 424 NBA
   games the lines only one or two books made look good hit 51 in 100, of 828, and needed 55. What
   four or more agreed on came true.
   **An easier number is never rated less likely than a harder one.** When a player has several
   numbers for one stat (goblins, the standard line, demons) and two of their prices are the
   wrong way round, or under half as far apart as the stat's spread says they should be, the desk
   keeps the one it trusts more: the standard line's, then sportsbooks' over the sheet's alone,
   then the one with more books behind it.
   The Board's edge, Pick of the Day, Best entry, same-game pairs, the slip's EV, the AI
   analyst and the Track record all go by the counted chance and show it next to the
   market's; closing-line value stays on the market's.
4. **PrizePicks behind.** Sportsbooks move a player's number, or the price on it, as news and
   money come in, and PrizePicks' line can sit where it was for a while. The desk flags a
   side worth 53% or more when the books hang a better number for it than PrizePicks does, or
   the same number at a price that has moved 3 points or more toward it since they opened. In
   the same 182 games the books' number moved a step or more on 31% of props; a line left at
   the old number was then worth 57.7% or better 36% of the time, and those hit 64%. When
   PrizePicks' number was read before the books' latest prices, the line says to check the
   app first. A number newer than their prices isn't behind them, so it isn't flagged.
5. **It learns nightly.** From 5 AM Eastern, with no page open, it reads the last game day's
   closing prices and final stats (one of SportsGameOdds' 2,500 free monthly reads per game, so
   it needs that key), scores every line it had priced in those games, and adjusts three things:
   each stat's spread, how much of a sheet-only chance counts, and how much of an early lean is
   lost, in each league. The starting values weigh as much as the games behind them, so one odd
   night moves little. A night it misses is read later, up to a week back. The Track record page
   shows what it has learned.
6. **PrizePicks legs** are scored as the counted chance minus the per-leg break-even
   of the entry type you choose (official payout table: 2-pick Power 57.7%,
   6-pick Flex 54.2%). Goblin and demon payouts are unpublished, so those show a fair
   price but no edge. PrizePicks also marks many standard lines **odds-adjusted**
   (they pay differently from the table and the multiplier isn't published). Rows the
   free cheat sheet flags get an "adj. payout" marker; their edge assumes the standard
   payout, so check what the app pays.
7. **Straight bets** at each venue are priced against a fair value that leaves that
   venue out, after exchange fees (Kalshi's `0.07 × p × (1 − p)` by default).
8. **Entries** get exact Power/Flex EV and a multi-outcome Kelly stake. Picks from
   different games are independent (Poisson-binomial); picks that share a game are
   priced with how they move together (see Same-game correlation below). To be worth playing an
   entry has to clear break-even by a point for each of its picks, because the chances can be off
   by that much: good picks were worth about a point less by the start than they looked. And money
   already on the same games counts toward one limit (twice the cap for a single entry), since
   those entries win and lose together.

## Analysis pages

| Page | What it does |
|------|--------------|
| **Pick of the Day** (top of Board) | The standard line the market thinks is most likely to hit, among lines at or above the 2-pick break-even (57.7%) with four or more sportsbooks agreeing (two in tennis and for first-quarter points), prices recent enough for the start time, and nobody the injury report says may miss the game. Plain-English reasons and risks, a best partner from another game, and the minimum 2-pick payout that makes the pair worth it (so odds-adjusted payouts can be judged). Standard-payout lines come first: an odds-adjusted line is picked only when no standard one qualifies. The card shows the player's history against the line (last 10, this season, last season, head-to-head, home and away) and **game context**: the player's injury-report listing (red when out or doubtful, amber when questionable), tonight's venue with both teams' home/road records, teammates and opponents out, the week's player notes, and news flags worth a second look (suspension, personal matter, illness, playing-time limit, rest, trade talk, role change). When nothing qualifies it shows a **lean** instead: the safest line two books agree on, marked as short of break-even. Each game day's first pick (and first lean) is locked into a track record once the sportsbooks' prices and the injury report have been read, since either could change it; a lean only the cheat sheet prices isn't locked. A pick replaces that day's lean if its game hasn't started. NBA, NFL and NHL picks grade themselves from ESPN box scores once the game is over (hit, miss, push, or void when the player didn't play); anything else, or a correction, you set by hand. A pick locked without a partner gets a live one from another game, flagged when it's below the bar. Lines only on the free cheat sheet can go in the slip too. When picks are scarce, a note says why: how many of the lines the books price PrizePicks has marked odds-adjusted, and how good the best standard one is. **Beat the market:** the last price the desk sees before each game is kept as the pick's close, and the track record shows how often the market moved toward the pick (an early sign of good picks that needs far fewer games than a win-loss record). When the pick's price has moved 3 points or more since the desk first saw the line that day, the card says so: toward the pick under "Why this pick", away from it under "Watch out". |
| **AI analyst** (under Pick of the Day) | Optional. Gemini (free tier) or Claude reads the desk's numbers for today's 30 best-priced lines, plus each player's injury report, notes and venue, and gives a second opinion: ranked picks with reasons and risks, a 2-pick idea, traps, or a pass. Every pick it makes is kept and graded from box scores, so the card shows its track record against what the market expected. Off until you add a key (see below). |
| **Game lines** | Winners, spreads and totals for NBA, NFL, NHL and college games. Winners are priced by Kalshi and Polymarket (vig removed, both venues shown); spreads and totals come from Kalshi's ladders ("wins by over 8.5", "over 226.5"), read at any line between two quoted strikes (never extrapolated), with pushes on whole-number lines. Tap picks to build a combo, type your app's line and payout (1.96x, +150, 51¢), and see the chance it all hits, the break-even payout, EV per $1, any combo boost, the weakest leg, how each price has moved since you added it, and a warning when legs share a game. **I placed this** saves it to the Ledger, where it grades itself from Kalshi's final scores. |
| **Board** | Per league: source health (line age, price as-of time, credits), PrizePicks legs vs break-even, and +EV straight bets. **Grouped by game**, with a chip per game to show just that one: every game on the free cheat sheet or PrizePicks' whole board is listed (no credits), merged with the paid page and any game times you load into one line per prop (the newest number wins; a moved line says what it was). **Load every standard line · 1 cr** on a game reads up to 100 standard lines starting at its time, priced by the extra books (see API credits). Lines without a fair price are hidden unless you tick them in. Players who may not play are marked with their listing. Click a row for the player's two-season history against that line (for the side worth playing) and every price behind it. **PrizePicks behind the books** counts the lines it hasn't moved yet, with a filter to show only those. **Best entry** builds the strongest entry of your chosen type (e.g. 6-pick Flex) from every priced line (PrizePicks' whole board, saved boards and the free cheat sheet) with four or more sportsbooks, recent prices and nobody who may sit out. Lines at the standard payout in different games come first; spots those can't fill go to odds-adjusted lines from other games, then to a second pick from a game already used, and it says so. It shows the EV, the chance of profit, who it left out and why, the minimum payout that still makes it worth it when legs are odds-adjusted, and every entry type ranked. Picks from the same game are priced with how they move together, and it never builds an entry with every pick on one team (PrizePicks needs two). The "legs clearing" tile filters the table to those legs. |
| **Good picks** | Every line in every sport that counts what each pick of a 3-pick Power needs or more, with Pick of the Day marked: its market and counted chance, how far that is over a 3-pick's and a 2-pick's bar, the books behind it, and when PrizePicks was last seen with the number. One row a player, with their other good lines under it: those mostly hit or miss together. Set apart: picks that are only good in the entry the desk would play now, and ones whose number has probably changed since. A note names the players whose new numbers are waiting for newer prices. Below are today's earlier good picks and the last day's, with their results. Free. |
| **Other apps** | Underdog's, Sleeper's and Dabble's lines against the sportsbooks' prices, at what each app pays (see Other apps below): the entry of two or three picks worth playing at each, the other good picks, and the nearest that aren't. Free. |
| **Goblins & demons** | Every goblin (easier, pays less) and demon (harder, pays more) line from your saved boards and the cheat sheet, priced by the books and researched from two seasons of the player's game logs (ESPN, free): the desk's history chance (see below), last 10, this season, last season, head-to-head vs tonight's opponent, home and away, minutes or ice-time trend, rest, the same game context as Pick of the Day, plain-English reasons for and against, and a streak check against the streak study. The desk chance is the books' no-vig price for that number, or for the number they hang moved to it. When none of them is on the line, or the price there can't be used (see How it prices), the desk reads it off another line priced for the same player and stat (marked ≈), so the easier number always comes out at least as likely as the harder one. History is shown beside it and counts only when there's no price at all (marked "history only" and listed last): on finished games, adding it to a book's price didn't make the price any better. Pick up to six and it shows the chance all hit and the smallest Power payout worth taking, since PrizePicks doesn't publish goblin and demon payouts. |
| **Esports** | CS2, Valorant and other esports lines. No book prices esports props, so this doesn't price them: it tracks PrizePicks itself. For each line, where it opened, where it is now, how many times it moved, and the pick count PrizePicks reports (and its change over the last hour), with a summary of how many lines moved and whether the moved ones drew more picks. "Watch" flags lines drawing as many picks as the ones already moved, still at their opening number (the count doesn't say which side). Every check is kept for two weeks, so you can see how lines closed. Checks are manual: 1 credit per game with lines, nothing when there are none. |
| **Slip** | Re-prices your legs (from saved boards or the cheat sheet), compares every entry type, shows the hit distribution and a Kelly stake (less what you already have on the same games, once that reaches the limit for them). **Results:** once games start, each leg grades itself from ESPN box scores (NBA, NFL, NHL; free) with the player's number, and a Results card shows hits so far, what the entry pays as Flex or Power (voided legs shrink it the way PrizePicks does: any 3-pick with one void pays as a 2-pick Power), whether it's still alive, and buttons to log the result to the ledger or clear the slip. Pregame numbers fold away once every game has started. **Payout check:** type the payout the PrizePicks app shows for the same picks as a Power play and it says whether that's worth it (and the smallest payout that is), since PrizePicks doesn't publish what odds-adjusted lines pay. **Build best N** fills it with the N likeliest picks for any sport, by the same rules as Best entry: standard payouts and different games first, then whatever it takes to fill the rest, and it says which picks went against a preference and who was left out because they may not play. **Before you play** checks the slip before you enter it: who may sit, which numbers PrizePicks moved and which chances dropped, with a swap for each (see below). Swaps, removals, Clear and Build best can be undone for 10 seconds. **Same-game links:** picks that share a game are priced with how they move together, and a card shows each linked pair's both-hit chance next to the unrelated one. A warning shows if every pick is on one team, which PrizePicks doesn't allow. |
| **Ledger** | Logs bets with the fair value at placement; tracks EV, CLV, actual vs expected profit, CSV export. Game-line combos saved from Game lines grade themselves (leg by leg) from Kalshi's final scores; a pushed leg is flagged so you can enter what the app actually paid. PrizePicks entries logged from the slip grade themselves too, leg by leg, from ESPN box scores. Deleting a bet can be undone for 10 seconds. Synced between your devices. |
| **Track record** | Every line the free cheat sheet prices is saved while the desk is open and graded after the game, overnight from SportsGameOdds' results or from ESPN box scores (NBA, NFL, NHL; free, no credits), to check what everything else rests on: do the desk's chances come true? How the desk scores against the last prices and a coin, which groups stand out once you allow for how many were looked at, and every idea tested so far. A calibration chart and table by band, with 95% ranges; how often lines counted at the 2-pick break-even or better hit; whether lines the market moved on keep going; whether the books closed where the desk had them; what finished games have taught the desk; whether the player's own history adds anything to the price; and breakdowns by league, who priced the line, side, books behind it, payout type and stat. Filter by days, league, books and standard payout. See below. |
| **Same-game pairs** | Pairs of picks from one game that tend to hit together, priced with how they move together. Opponents make a 2-pick Power on their own; teammates come with the likeliest pick from another game, since PrizePicks needs two teams. Each shows the both-hit chance next to the unrelated one, the payout the entry needs to be worth playing, and its EV at the standard payout. Pairs at the standard payout come first; ones with an odds-adjusted pick follow, to be judged by the payout they need. One player's stats together (Stacks) are listed apart without an EV, because PrizePicks sets their payout. Free (ESPN box scores). |
| **Players** | Search anyone with a line up, across every saved board, the cheat sheet, goblins and demons, and esports. One page per player: every prop with both sides priced and add-to-slip buttons, two seasons of history against any line, their goblins and demons, and their esports lines. Free. |
| **How it works** | The Simple guide, plus the numbers behind it, what costs credits and what every page is for. The Board shows a dismissible pointer to it on each device's first visit. |
| **What the words mean** | The glossary: every betting term the desk uses, in plain words. The same meanings pop up from dotted words on the other pages. |
| **Calculators** | Odds converter, two-way de-vig, EV/Kelly with fees, pick'em entry pricer, and what a run of entries can do to a budget: unlucky, typical and lucky, the drop to expect along the way, and the longest stretch without a win, from 4,000 made-up runs (`src/lib/swings.ts`). |
| **Settings** | Bankroll, Kelly multiplier, caps, de-vig method, venue weights, fees, credit reserve, cache. **Your limits:** a weekly loss limit, a daily cap on bets logged, and breaks (24 hours to 30 days); a banner on every page warns when you're close or past one, and logging more asks first. **Backup:** download everything the desk keeps in the browser as a file, or restore one (checked before anything is replaced; your current data downloads first). |
| **Since your last visit** (top of Board) | What settled while you were away: Pick of the Day results, ledger bets with their net, and slip legs that finished. Each device keeps its own "last visit". |

## Setup

```bash
npm install
cp .env.example .env.local   # add PRIZEPICKS_API_KEY
npm run dev                  # http://127.0.0.1:43127
```

The key is read only on the server (`src/lib/server/prizepicks-api.ts`, guarded by
`server-only`). It never reaches the browser, the cache or logs. `.env.local` is
gitignored. The optional keys (`PROPLINE_API_KEY`, `PARLAY_API_KEY`, `SPORTSGAMEODDS_API_KEY`, `ODDSPAPI_API_KEY`,
the AI analyst's) follow the same rules.

## On your phone

```bash
npm run phone                  # builds, then serves on your Wi-Fi at port 43128
npm run phone -- --skip-build  # starts the last build again
```

It prints the address to open on your phone (same Wi-Fi) and a passcode. The first run creates a
6-digit `DESK_PASSCODE` in `.env.local`; change it there to sign every device out. The phone server is
locked (`src/proxy.ts`): every page and API route needs the passcode cookie, wrong guesses slow down after
five, and only icons and the app manifest are open so the home-screen icon works. `npm run dev` on the PC
stays unlocked.

On iPhone, Share → Add to Home Screen opens it full screen; on Android, ⋮ → Add to Home screen. Pages switch
to a tab bar and card lists on narrow screens.

It stays with the desk while it runs: when the desk stops by itself it's started again, and when `npm run ship` has a newer
build ready it changes over within seconds, or back again if that one doesn't start.

The slip, ledger, Pick of the Day record, combo and settings sync through the desk (`/api/sync`, stored in
`.cache/sync-*.json`, which clearing the API cache leaves alone, like the track record's `.cache/track-*.json`). Each item has a version number; edits go
up within a second, and other devices' edits come down on open, on focus and every 30 seconds. Bets and
picks merge by id, so nothing logged on either device is lost; the slip, combo and settings keep the latest
edit. That goes for devices opening the same address: the PC's `npm run dev` desk and the phone server each keep
their own. The phone only works while the PC is on and running `npm run phone`.

If the phone can't connect: allow Node.js when Windows Firewall asks (private networks), make sure the PC's
Wi-Fi is set to a Private network, and use the address the script marks "try this one first".

## Alerts on your phone

Good numbers can be gone in minutes, so the desk can say so by itself: **Settings → Alerts on your phone → Turn on
alerts**. They come through [ntfy](https://ntfy.sh), a free app for iPhone and Android with no account. The desk makes
up a name nobody could guess (`desk-xxxx-xxxx-xxxx`); you subscribe to it in ntfy, and **Send a test** shows it works.

An alert is something you can play as it is: a PrizePicks entry or a discount with what to put next to it, or an
entry at another app you use. It names the picks, says how often they hit and what they come to on average, and
when to skip it. A player is in one alert a day at most, there are 12 a day at most (3 for each other app, three hours
apart), and none between 11 PM and 9 AM Central. A quiet day means nothing was good enough.

It also says how an entry did. Tap **I played it** on one, and once its games are over your phone gets which picks
hit and what the entry pays times your money, never how much you put in (`src/lib/result-alerts.ts`). Results come
until 1 AM Central, and one that's later waits for 9 AM. An entry with a pick ESPN has no box scores for (college
games, for one) has to be marked in Results instead.

Prices move while you're in the app, so the page can have other picks by the time you're back. It remembers what you
opened, on that device, and asks whether you played it. What your phone was told today is on Picks too, with the same
button. Once you've played someone, the page and the alerts leave them out of what's next: two entries with the same
player mostly win and lose together, and PrizePicks takes a discount in one entry only.

They're sent by the check before games (`src/lib/alerts.ts`, `src/lib/server/alerts.ts`), so the PC has to be on with
the desk running. They go through ntfy's servers with nothing about you in them, and the name is all that keeps them
private: anyone who has it can read them. Settings makes a new one when you want.

## Extra books (optional, free keys)

The free cheat sheet usually prices a line with one or two books, and its chances run high. Four free APIs
price the same PrizePicks lines properly. **PropLine is the one to have**: with it the others mostly stand by.

| Source | Key | Books | Free plan |
|--------|-----|-------|-----------|
| [PropLine](https://prop-line.com) | `PROPLINE_API_KEY` | DraftKings, FanDuel, BetMGM, BetRivers, Fanatics, theScore Bet (once ESPN BET), Hard Rock, Bovada, Pinnacle, Novig and ProphetX, with PrizePicks' whole board, its discounts, Underdog, Sleeper and Dabble | 1,000 requests a day; one reads a league, as of the last minute or two |
| [ParlayAPI](https://parlay-api.com) | `PARLAY_API_KEY` | PropLine's spare: DraftKings, FanDuel, BetMGM, Caesars, BetRivers, Fanatics, Hard Rock, Bovada and ProphetX, with PrizePicks' normal lines, Underdog and Sleeper | 1,000 credits a month; one game takes 3, as of the last few minutes |
| [SportsGameOdds](https://sportsgameodds.com) | `SPORTSGAMEODDS_API_KEY` | DraftKings, FanDuel, Caesars, BetMGM, ESPN BET, Bovada | 2,500 objects a month (each game in an answer counts once), prices updated every 10 minutes |
| [OddsPapi](https://oddspapi.io) | `ODDSPAPI_API_KEY` | Pinnacle (the sharpest book), PrizePicks' whole board, and tennis | 250 requests a month; one request reads every league |

Add the keys to `.env.local` and restart. All four plans stop at their limit and never charge.

**How they're used.** NBA, NFL, NHL and college football props (PropLine and SportsGameOdds), and NBA, NFL, NHL and
college basketball (OddsPapi; Pinnacle rarely prices college props). A book's price counts when it quotes
both sides and the game hasn't started; at another number than PrizePicks' it's moved there (see How it
prices). Names and stats are matched to PrizePicks' (NHL "Goals" is SportsGameOdds' `points`, "any
touchdown" is over 0.5, and so on). Each book is de-vigged like the others and weighted by your venue
weights (Pinnacle 3, DraftKings 2, Caesars, BetMGM and ESPN BET 1, Bovada 0.75 by default; the server uses
the weights last synced from your devices). An exchange (Novig, ProphetX) counts as the middle of what's bid and asked,
and not at all when the two are more than 10 points apart: such middles sat 3 to 5 points off, always toward Less. When they price a cheat-sheet line they alone set its chance,
and it shows their read time; the sheet's own chance is kept only to compare on the Track record page. A
standard line shows the side they favour; goblins and demons stay More. One or two books putting a standard
line past 80% usually hang a different market, so that price isn't used. The Board adds
their quotes to its own (marked SGO or OddsPapi in a row's prices) and counts them toward fair value, but
never offers them as straight bets, since they're read every 30 minutes to 3 hours; a book the PrizePicks
API already quotes for the row (FanDuel) keeps the API's price.

**When they're read.** When a page asks, or the check before games does, and only for leagues with games in the next
12 hours. A price counts for a third of the time left before the game, between 30 minutes and 3 hours.

**PropLine** (`src/lib/propline.ts`, `src/lib/server/propline.ts`) is read every 2 minutes from 100 minutes before a
league's next game until its last one starts, every 3 minutes earlier in the day (8 AM to 11 PM Central), and every 20
at night, or 10 with a page open. Good numbers come up all day: of 674 in 326 NBA games (Oct 20 to Dec 20, 2026) two
thirds first showed up more than 100 minutes ahead, hardly any before 8 AM, and half of those lasted 5 minutes. A day's
1,000 requests cover that most days. When they don't, on a football Sunday or a holiday, the last 100 minutes keep
their 2 and the hours before get what's left: every 5 to 7 minutes on average on the busiest days of the next two weeks'
schedules, and 17 at the most. One answer has the sportsbooks' prices and PrizePicks' numbers from the same minute, so a
number that just moved is judged by prices that saw it move. It's 0.5 to 8 MB as sent (8 for 15 NBA games), so a busy
day comes to 2 to 4 of the 5 GB the plan allows. Unpacked those 15 games are 110 MB, nearly half of it one-sided ladders
the desk can't use and can't leave out, and putting that together takes PropLine 13 to 15 seconds. On Dec 23, 2026 it
gave up after 40, twice in a row, and the desk went nine minutes without NBA prices. So a league that takes too long is
asked for again at once in two shares of the stats, or in four when those do too, and stays that way for two hours; the
day's plan counts the extra requests. Two shares took 9 seconds and came to the same prices. Kalshi is one of its books
and is never asked for: its terms don't allow this use. On Dec 22, 2026 all but one of 1,146 PrizePicks lines matched the
board OddsPapi had three minutes earlier, and that one had just moved.

At 6 PM on Dec 23, 2026, half an hour before five NBA games, whole leagues stopped getting through, and PropLine began to
refuse more than two requests that big at once. One game by itself isn't that big: those still came, in 11 to 19 seconds
each. So shares are read one after the other, two leagues at a time, and when a league fails the next 8 games to start
within 100 minutes are read by themselves. Until the league gets through again they come first at every try.

**First-quarter points** (`src/lib/first-quarter.ts`) come in the NBA's answer, from PrizePicks' NBA1Q board, FanDuel and
BetRivers. It's the one board of quarters and halves with two sportsbooks to judge it by, and both have to have a price:
FanDuel does from the night before, BetRivers from 7 to 11 hours ahead. Hard Rock prices them too, but close to FanDuel's.
On 122 games kept aside the numbers those two made look good said 57.8 and hit 55.2 (79 of 143), and were worth 57.2 at
the start. ESPN's play-by-play scores them.

**ParlayAPI** (`src/lib/parlay.ts`, `src/lib/server/parlay.ts`) fills in when PropLine hasn't answered for 5 minutes, for
one league or for all of them, or is out of requests for the day. It's asked for one game at a time, since a whole league
in one answer comes back cut short: every 10 minutes from 100 minutes before the start and once an hour earlier in the
day, while a page is open or the check before games runs. What it says of a game takes the place of what PropLine last had
on it, with its own time, and PropLine's next read takes the place of all of it. A day may take a third of what's left of
the month; when that won't cover every game, the last 100 minutes come first and all of them are read a little less often.
It doesn't say which sides PrizePicks takes, and has no ids for its lines, so those stay as PropLine last had them. A
number that changed in the meantime counts from when it was first seen.

Checked on Dec 23, 2026 against PropLine in the same second. On an NBA game it had 174 of 175 normal lines, all with the
same number (the other had just moved), 59 of them with four sportsbooks where PropLine had 62, and chances 0.2 points
apart in the middle and 1.6 at most. On an NFL game 30 hours ahead it had every line, but only 14 with four
sportsbooks where PropLine had 36, so there SportsGameOdds is asked as well. The NHL had no games to check, and goes the same
way. College football isn't asked for: it has some of those games twice, under other names. Kalshi and Polymarket are among
its books too and are never asked for. Its terms: your own use, one account a person, prices kept 90 days at most (the
desk keeps only the last read), and 21 or older when it's for betting.

When neither answers, the other two take over, and what follows is how they go. While one does, SportsGameOdds is mostly
only asked where the sportsbooks opened, once a game, and OddsPapi only for tennis.

SportsGameOdds counts games, so each goes by its own clock (`src/lib/game-reads.ts`). A league's games are looked
up once, and again when PrizePicks lists one the desk doesn't know. After that each is read by itself, for one
object: first the ones PrizePicks' board was just read for, since that's when the desk sees every number and
good ones are mostly gone within minutes; then the ones whose prices have run out, the soonest first, with a read
kept back for each game still to come today. Pinnacle's prices for every league take one OddsPapi request, right after the board's.

Until Dec 22, 2026 a whole league was read again as often as its first game needed, and on a busy night the
day's share was gone before most games came close. From Dec 16 to 21, 453 of the 931 NBA lines the desk looked
at in their last hour and a half had no price that still counted, so they could only be skips. Replaying the 49
nights from Nov 1 to Dec 19 on the same allowances, 97 to 99% of the games on a board now have prices (72 to 80%
before) and 71 to 81% have Pinnacle's (34 to 44%). In 326 of those NBA games, with two sportsbooks standing
in for the seven, that's 45 good lines where there were 36 with no page open, 38 for 29 with four visits a day
and 30 for 27 with a page open all day, worth as much by the start as before. That says how many turn up, not how
good they are: what only two sportsbooks like hits less than they say, whichever way it's read, which is why a pick takes four.
Run through the whole desk, Dec 1 to 14 comes to 193 good picks where there were 153, on 1,090 objects instead of
1,244: they said 58.7 and hit 60.9 (184 scored), and 58.8 and 62.8 before (148). An entry turned up on 13 of the 14
nights either way. The prices between the open and the close are made up there, so it shows how the reading works, not what it wins.

Reads are one at a time and paced so the month lasts: each day gets an even share of what's left, and a busy day
may take half as much again, with a reserve (100 SportsGameOdds objects, 10 OddsPapi requests) held back. Up to a
quarter of a day's SportsGameOdds share goes to the nightly lesson, one object per finished game. **A pick's own game**
is read again, for one object, when a line in it would be good but PrizePicks' number is newer than the prices, or when a good
pick's prices are halfway to too old for its game (15 minutes, in the last hour and a half). That's up to 4 at once
and 30 a day, half of them kept for the last two hours before a game, and none twice within 5 minutes. Six in ten of a day's OddsPapi
requests go to PrizePicks' whole board and the rest to Pinnacle; on days with tennis it's four in ten each for
the board and tennis. **Settings → Data: extra
books** shows each source's usage (read from the source itself), when each league was read, the next
read, and errors, and has **Read now** (skips anything read in the last 10 minutes). Reads are cached in
`.cache/books-*.json`; clearing the API cache keeps them.

**Checking they help.** Books copy each other, so seven books aren't seven opinions. The Track record
keeps the sheet's chance and the extra books' apart for every line both priced and, once graded, compares
the sheet alone, the extra books alone (the desk's price) and the two averaged on log loss. Its moved lines
compare like with like: the extra books when the same number of them priced both readings, else the sheet's
own books, so books joining never reads as a move.

## The check before games

PrizePicks posts a number near 50-50 and is slow to change it, while the sportsbooks' prices keep moving until
the start. So good picks are mostly lines that got left behind, they turn up late, and few of them are on the
free cheat sheet. The desk looks for them by itself, with no page open, for as long as `npm run phone` or
`npm run dev` is running (`src/lib/pregame.ts`, `src/lib/server/pregame.ts`):

- **When.** With a PropLine key, after every read of it: every 2 minutes from an hour and a half before a game, every
  3 minutes earlier in the day and every 20 at night. That needs no credits and nothing below about boards and pages: PrizePicks'
  numbers and the sportsbooks' prices come together. It goes on as often while PropLine doesn't answer: it's mostly
  back within minutes, and its spare goes by the same looks. Without a key, every 10 minutes from 90
  minutes before a game until it starts, for the NBA, NFL, NHL and college football. Between times it only reads the free cheat sheet once an hour,
  to learn when the next games are.
- **What it reads.** The cheat sheet (free), the extra books when their last prices are running out, the injury
  report, and **PrizePicks' whole board**: with the OddsPapi key, one free request brings every normal line with a
  half-point number in five leagues, about 1,600 on a full night where the sheet has 200 (`src/lib/full-board.ts`).
  It's read about 50 minutes before each wave of games, again when an entry's numbers need checking, and when
  someone opens a page in the last 90 minutes and the last read is over 10 minutes old.
- **What credits are for.** PropLine's board has every normal line, and so has its spare's, so none are spent while one of
  them answers. OddsPapi's leaves out whole numbers and a few stats, and up to 3 PrizePicks credits a day fill that in. A page costs 1 credit
  and is 100 standard lines of one stat for games that start close together: the one where the books' prices have
  moved the most since they opened, on lines the board didn't have, and only when that should turn up a good pick in
  at least one game.
- **Making sure of the numbers.** In the last hours before a game PrizePicks changes about one number in five an
  hour, and the good ones go first: half within 10 minutes. So a pick whose number hasn't been seen for 15
  minutes, or that only looks good since it was, is marked **Check the number**. And an entry whose numbers were
  read more than 8 minutes ago is shown only once they've been seen again: on the board when they're all
  half-point ones (free), or by asking PrizePicks (`/api/v1/entry-link`, 1 credit for up to 6; free when one is
  gone, which the answer names). One of the day's credits waits for this until the last games are 45 minutes off,
  and until it's done the pages say the desk is checking. When neither is left, the entry is shown with a warning
  to look at the numbers first (`src/lib/readings.ts`, `src/lib/reread.ts`).
- **Looking again as you open a page.** Good numbers go so fast that what was read three minutes ago is often old: of
  627 good ones in 424 NBA games 29 in 100 were gone within 2 minutes and 54 within 10. So with a PropLine key, opening
  Picks, Good picks or the Board, or coming back to one from an app, first reads the games of the best picks again, three at
  most and each at most every 45 seconds, and the other apps' lines where they have picks (`src/lib/server/look-again.ts`).
  A game takes 2 to 3 seconds. Until then the page shows what was read before and says it's checking. After 4 seconds it
  stops waiting, and asks once more for what comes in later. A pick whose number was changed says to what, when, and how
  often it hits there.
- **Making sure of the prices.** Each look reads PrizePicks' board before the sportsbooks, so their prices are the
  newer of the two. Where they aren't, the game is read again before anything in it is called good (see Extra books).
- **How much looking often is worth.** In 326 NBA games (Nov 1 to Dec 19, 2026) a look every 2 minutes would have
  come across 252 good picks where the old reads found 34 to 47. Half were gone within 6 minutes and 106 were still
  there after 5, which is what the alerts are for. Caught in time they were worth about 55 in 100. Looking every 3
  minutes from 8 AM comes across 9.4 good lines a night, where every 10 to 20 minutes until the last 100 found 7.
- **What it finds** is judged like any other line and shown on Picks and Good picks: an entry of 2 to 6 picks from
  different games with the least the app has to pay for it, or that there's nothing. Looking more doesn't
  lower the bar. The good picks, one a player, and the first entry are saved with the sportsbooks' last prices on them, and
  scored the next day from box scores (see Is the desk any good?).

It needs an extra-books key to judge picks by. **Settings → The check before games** sets the credits a day (0 to
3; 0 sticks to what's free) and shows what it did. It never goes into your reserve, spreads what's left over the
rest of the month, and counts a credit before asking, so a crash can't lead to one too many. `DESK_PREGAME=off`
in `.env.local` turns it off.

Replaying the evenings of Dec 1 to 14, 2026 (real closing prices and results; the prices in between, and when
PrizePicks moved its numbers, made up), there was an entry on 12 of 14 nights, and every number in it was still
PrizePicks' when it was found. Looking every 10 minutes after that, they all still held 73 times in 100, or 34 with
the page's warning on it. The two weeks took 4 PrizePicks credits, where it was 28 to 30 before the desk could read
the whole board, about 160 OddsPapi requests, and 102 SportsGameOdds objects for games read by themselves. There
were 153 good picks, 143 counting each player once a night. They hit 63 times in 100 where their chances said 59, on
the 145 that played, so that's luck as much as anything. PrizePicks pays less than normal on many such lines, which
the replay can't know, so check the payout.

**Two desks on one PC.** `npm run dev` and `npm run phone` from two folders each keep their own saved data. Set
`DESK_SHARED_DIR` in one to the other's `.cache` folder (`DESK_SHARED_DIR=../.cache`) and they share everything
that comes out of a monthly allowance: lines, the sportsbooks' prices, the credit count and this check, which then
runs once for both. The slip, bets and settings stay each desk's own. The desk with the setting reads the other's too
when it does the check, so an alert never goes against a pick on either slip, or to an app left out on either.

## Discounts

On Tuesdays ("Taco Tuesday") and in Flash Sales PrizePicks lowers one player's number for a few hours, and More then
hits far more often than it has to. In the leagues PropLine has, the desk finds them on PrizePicks' board by itself
(`src/lib/discount.ts`): the first page and Good picks say how often each hits, whether it's worth using, and the best
pick to put next to it. Any other can be typed in on **Look up a player**.

The chance is the sportsbooks' at the normal number, moved down to the discounted one, less two points: in 424 NBA
games numbers of 14.5 or more, lowered by 15, 20 and 25%, said 67, 72 and 78 and hit 66, 71 and 76. Against what
sportsbooks charge for the lowered number itself, where two or more do, it's within a point.

PrizePicks says a discount pays the same, and its payout rules say it can change that, so look at what the app
shows. Each goes in one entry, usually up to a small amount, and not with another promo. The desk keeps score of the
ones it called worth using.

## Other apps

Underdog, Sleeper and Dabble have the same kind of picks at their own numbers and payouts. PropLine has their lines too, so
the desk holds them against the same sportsbook prices (`src/lib/apps.ts`). What's worth playing is on **Picks**, with
the switch at its top, and on **Other apps** in Analysis. **Settings → Apps you use** leaves one out, from the pages
and the alerts.

- **What they pay.** Two picks on Underdog's Standard pay 3.5 times and three 6.5, times each pick's own multiplier when
  it shows one; at Sleeper a pick shows its multiplier and an entry pays them multiplied together. So a normal pick on
  Underdog has to hit about 54 in 100, where PrizePicks' 2-pick needs 58. Dabble's All-In pays 3 and 6 times, as at
  PrizePicks, but Dabble prices every pick itself, and that price over 2 is the pick's share of the payout. The desk
  asks a point more of all of them. Dabble's help pages don't give that formula (PropLine's do), so go by what the app
  shows: each entry says the least it has to pay.
- **How they're judged.** By four or more sportsbooks, on numbers seen in the last half hour, for games in the next
  36 hours. The desk starts from the app's own opinion, which its prices give away, and counts how far the
  sportsbooks are from that a little short, the way it does with PrizePicks' 50-50. A pick under 40 in 100 is left
  out, whatever it pays: being a point off means a lot there, and an entry with one hardly ever hits.
- **Two or three.** An entry is the best three picks from different games, or two when the third adds too little.
- **Don't expect many on Underdog and Sleeper.** At midday on Dec 22, 2026, one of their 1,791 lines was good enough.
  Their numbers follow the sportsbooks closely, and where one looks easy they pay less for it.
- **Dabble has more.** That midday 22 of its 883 lines were good enough for a 2-pick, and by the sportsbooks' evening
  prices 53 of 61 looked at again still were. That night's 33 with a result hit 17 times where the desk said 14, which
  proves nothing yet. The desk keeps score of each app apart.
- **They move fast.** At 11:50 AM on Dec 23, 2026 the desk had less than 18.5 points for a player on Underdog, and at
  11:52 Underdog went to 17.5. Of the 16 it had noted there that morning, 7 had another number or were gone by noon. So
  a page that's opened, or come back to after half a minute, has those lines read again first (`refreshAppLines`): the
  apps by themselves are half a second and one request a league, only for leagues with a good or nearly good pick, and
  not when they're under 45 seconds old. PropLine itself is a minute or two behind the app.
- **Getting them in.** None of them has a link that fills picks in, as PrizePicks does. The button on a ticket copies one
  player's name and opens the app, and has the next name when you're back; a tap on any name copies it. It's the name as
  that app writes it, since its search doesn't find another spelling. Underdog and Dabble open from the page and from an
  alert.
- **Never against yourself.** The other side of a pick on your slip, or in an entry you saved, is left out.

Whether an app is open to you depends on where you live, and changes. The desk doesn't know, so check there.

## Tennis

PrizePicks lists tennis whenever there's a tour event on (the next season starts January 1, 2027). With the
OddsPapi key the desk reads the matches on the free sheet from 90 minutes before the first of them, and again every
3.5 hours: PrizePicks' lines, and prices from Pinnacle and BetRivers (4 requests a look, `src/lib/tennis.ts`). It
judges Total Games, Total Games Won, Aces, Double Faults and Break Points Won, and a good pick takes both books.
Games and games won score themselves from ESPN's set scores; aces, faults, breaks and any match somebody quit are
yours to mark. There's no injury report, so look a player up before you play one.

**Don't expect many good picks from it.** On 838 matches of autumn 2026 (the US Open, Beijing, Shanghai, Wuhan and
Paris) PrizePicks' number was the sportsbooks' own on 1,200 of 1,201 lines, and two books called a line good 3
times. The likelier side hit 53 in 100, and a good pick needs 56.

## A pick keeps its side

Sportsbooks' prices cross 50-50 all day and PrizePicks moves its numbers, so the likelier side of a line can turn
around after you've played it. Following it gains nothing: of 290 lines that crossed in December 2026 the first side
won 138 and the last one 152. So the desk remembers which side of a player's stat it has shown at 52 in 100 or more
(`src/lib/shown.ts`), and keeps to it until the other side is good enough to play. When a pick has sunk or turned, it
says what it was and when. One on your slip, or in an entry you saved, is marked and always shown on your side.

Stats that count some of the same things are held together too. When the desk had More on a player's rebounds +
assists at 54.5 in 100 or better, and later likes Less on the rebounds alone, the second one says so: played together they
mostly cancel out. The same goes for one on your slip or in an entry you saved.

## When to play a pick

When you see it, if the app still shows the same number. No hour is better than another: over 424 NBA games (Oct 20 to
Dec 20, 2026) good numbers found 8 hours ahead were worth 56.1 in 100 by the start, those from the last half hour 56.4,
and those in between 55.1 to 56.1. How many are gone after 1, 2, 3, 5 and 10 minutes: 16, 29, 36, 45 and 54 in 100. For someone who
only looks once, the last hour and a half has the most up, and the fewest surprises: of numbers found 4 hours ahead or more,
8 to 9 in 100 looked like the wrong side by the start, and in 15 of 326 the player didn't play.

## Recent games

Wherever a pick shows how a player has done lately, the desk counted it from ESPN's box scores (NBA, NFL and NHL;
other sports show nothing). It says what the player did first ("Went over 19.5 in 9 of the last 10 games"), then
what that means for the pick, with the numbers themselves next to it, and points out a long absence among them. The
cheat sheet's own counts aren't used: they only cover games PrizePicks graded for that stat, and on Dec 16, 2026, 86
of 191 were off. The desk's matched SportsGameOdds' final results on 135 of the 136 lines both had, and one was a single save
apart. All-Star and national-team games are left out.

## Before you play

An entry can go stale between building it and entering it. The Slip's **Before you play** card checks every
pick against the latest free reads and says what to do:

| It checks | With | Fix it | Look again |
|-----------|------|--------|------------|
| Is the player expected to play? | ESPN's injury report (NBA, NFL, NHL); for goalie saves, ESPN's starting goalie | Out, doubtful or on injured reserve and not due back by game day, or another goalie is confirmed | Questionable or day-to-day, or another goalie is expected |
| Does PrizePicks still have that number? | The cheat sheet and your saved boards, whichever saw it last | It has another number now (with the chance there) | The line can't be found any more, or the pick only turned good after the number was last seen, so it has probably changed |
| Are the prices newer than the number? | When PrizePicks put it up, and when the sportsbooks were read | | The number is newer, so nobody knows yet how good it is: leave it until there are new prices |
| Has the chance dropped? | The same prices as everywhere else | | Down 2 points or more since you added it |

Each flagged pick comes with buttons: use the new number, swap in the next-best pick (chosen the way Build
best does, and never a worse one for a pick that can still be played), or remove it. What the desk can't
check is listed as that, never as fine: a sport with no injury report, a goalie not confirmed yet, prices too
old for the start time. With nothing to fix it still says when the entry loses money on average. Once the
entry is logged only the injury news stays, and the card goes away when every game has started. **Check
again** re-reads the cheat sheet and the injury report for free (ESPN at most every 2 minutes).

**When someone doesn't play.** PrizePicks takes that pick out and pays the entry as the next size down: any
3-pick becomes a 2-pick Power, and a 2-pick is refunded, as is an entry whose remaining picks are all on one
team ([their rule](https://www.prizepicks.com/help-center/dnps-reboots-and-ties)). The card says what that
would mean for your entry, and the Slip's results and the Ledger pay voided picks that way.

**Everywhere else.** The same report keeps players who may sit out of Pick of the Day, Best entry, Build
best, Same-game pairs and the AI analyst's lines, and marks them on the Board and Goblins & demons. On Dec
15, 2026, the best 5-pick would have had a questionable player in it.

## AI analyst (optional)

The **AI analyst** card under Pick of the Day sends today's 30 best-priced lines (nobody who may sit) to an AI: Gemini
(`gemini-3.8-flash`) or Claude (Claude Opus 5.5). It sends the desk's own numbers for each line: market
chance, books, payout type, two seasons of history (with the home/away split), minutes, rest, the current
streak, the streak study, and for NBA, NFL and NHL each player's **context** from ESPN: injury-report
listing and when it was read, tonight's venue and both teams' home/road records, teammates and opponents
out, the week's player notes, and news flags. The prompt tells it how to weigh these (out or doubtful is
never a pick; questionable is a stated risk; team records are color, not a reason). The model answers in a
fixed shape: up to three ranked picks with reasons and risks, a 2-pick idea from different games, up to
three traps, or a pass. Lines it names that weren't sent are dropped. The numbers shown next to each pick
are the desk's, not the model's. It can't see confirmed lineups or news newer than ESPN's, and the card
says so.

**Track record:** each pick the AI makes is saved on the server (`.cache/ai-picks.json`, once per line per
game day) and graded from ESPN box scores when the card loads, at most every 10 minutes. The card shows
"x of n hit, market expected y" for all picks and high-confidence picks, and a list of recent ones.

It's off until the server has a key. The free way is a Gemini key:

```bash
# .env.local
GEMINI_API_KEY=...             # aistudio.google.com/apikey (free tier: no charge)
# ANTHROPIC_API_KEY=...        # or Claude: console.anthropic.com (pay per use, separate from Claude.ai)
# DESK_AI_PROVIDER=claude      # with both keys, Gemini is used unless you set this
# DESK_AI_MODEL=gemini-3.8-flash
# DESK_AI_DAILY_LIMIT=20
```

**Gemini:** on Google's free tier a run costs nothing, within Google's per-minute and per-day limits (the
card says when one is hit). On the free tier Google may use what's sent to improve its products; the desk
sends only public lines and stats. If billing is turned on for the key's project, a run costs a few cents
(the card shows the paid-rate price). The desk calls Gemini's `generateContent` REST endpoint with the key
in a header, asking for JSON in a fixed schema.

A Google AI Pro (or Gemini Advanced) subscription is for the Gemini app and doesn't cover API calls: the
API's free tier and its billing are separate, set per project in AI Studio (aistudio.google.com/projects,
"Billing tier" column). Gemini's built-in Google Search grounding is not used: it isn't available on the
free tier for this model, and with billing it's 5,000 free searches a month, then $14 per 1,000. The desk
uses ESPN's free injury report and player notes instead.

**Claude:** add `ANTHROPIC_API_KEY`, or run `ant auth login` and set `DESK_AI=1`. Each run is billed to
that account, usually $0.10–0.30. Refusals fall back to the model Anthropic recommends
(`server-side-fallback-2026-07-01`).

Either way, runs only happen when you press the button. There's a 2-minute cooldown and a daily cap (20 by
default), and the card shows each run's tokens and cost. Keys are read only on the server
(`src/lib/server/analyst.ts`).

## Streak study

`/api/streaks` answers "after a player hits a line several games running, how often does the next game go
the same way?" It takes today's NBA, NFL and NHL lines (the cheat sheet plus saved boards, read from cache,
so no credits) and two seasons of ESPN logs. For runs of 3–6 straight overs or unders, it counts how often
the next game continued, next to how often those players go that way at all. It's rebuilt at most every
6 hours. The Goblins & demons page shows the table. Every player history shows a neutral **streak check**
line instead of counting the streak as a reason for or against. On 13 Dec 2026, across 258 lines (17,188 games):

- After 5 straight overs, the next game went over 70% of the time, against 69% for those players overall.
- After 5 straight unders, the next game went under 83% of the time, against 81% overall.

A streak doesn't make a miss "due", and it adds little beyond the player's usual rate. Past games are
measured against today's line, and books move lines after streaks, so this measures form, not whether a
streak beat the line posted at the time.

## API credits

With a PropLine key the desk doesn't need them for its picks: PrizePicks' whole board comes free with it (see Extra
books). They're the last resort, and what the Board's own buttons spend.

The Free plan has 100 credits a month. One board page (100 priced props) costs 5; an esports check costs 1 per game with lines (a compact read of up to 100);
coverage, the payout table and the public cheat sheet (`/prizepicks-plays-today`, used by
Pick of the Day, read at most every 10 minutes) are free. Game lines come from Kalshi's and
Polymarket's public market data (free, keyless, no credits; cached 3 minutes). Player game logs come
from ESPN's public site JSON (free, keyless, unofficial; this season cached 3 hours, last season a month; grading a finished Pick of the Day refetches that player's log at most every 15 minutes). Game context (injury report, starting goalies, scoreboard with home/road records, player notes) also comes from ESPN: injuries and the scoreboard are cached 10 minutes per league (`/api/injuries` serves all three leagues at once), notes 30 minutes per player, and a copy up to 12 hours old is shown, with its time, if ESPN is down. So the desk doesn't poll PrizePicks, apart from the check before games (up to 3 credits a day, one of them to read an entry's numbers again):

- Every response is cached in `.cache/` (gitignored); page loads read the cache.
- Refreshes are manual, reuse ETags (unchanged answers are free), and are held
  until the next price update (Free prices move every 5 minutes, 5–10 minutes behind).
- A refresh that would drop you below your reserve (default 10) asks first.

Each request sends a short `X-User-Request` task summary, which prizepicksapi.com
keeps for 35 days. Plans: <https://prizepicksapi.com/pricing>.

**Credits buy rows, not games.** The paid board page (`/api/v1/compare`) has no game, team or
start-time filter: 100 rows of its choosing cost 5 credits, and in practice they arrive one game at
a time, mostly goblins and demons (one NBA page held 18 standard lines). So the Board loads by game
time instead: `/api/v1/projections?tier=standard&start_after=…&start_before=…` (5 minutes before the
start to 15 after, so games starting together share one read) returns up to 100 standard lines for
1 credit, held there with `max_credits=1` (a read that would cost more is refused, unbilled). Those
rows carry no book prices, so only leagues the extra books cover can be loaded (NBA, NFL, NHL, CBB,
CFB), and their fair price comes from those books, at PrizePicks' number or moved to it, once a read is
recent enough to use. Further pages are 1 credit each (up to 5 per game time); reloading re-reads the same pages,
and unchanged pages are free 304s. Loaded game times, and the pages the check before games loads, are kept until 6 hours after they start.
The pages come in PrizePicks' own order, not game by game: the first live test (6:00 PM CT,
Dec 14) returned 99 ORL vs PHI lines, 1 BKN vs DET and none for CHA vs TOR. So each game's header
says how many of the loaded lines are its own, and when a game got few or none, it says so and
highlights **Next 100 · 1 cr**. A loaded line that confirms the number the paid page or free sheet
showed refreshes that line's "seen" time.

Routes that spend credits refuse cross-site requests, but the app has no login: do
not deploy it publicly without adding authentication.

## History model (backtested)

A player's history chance blends two estimates in log-odds: 60% a **stat curve** (the recent average
and spread, with the average rebuilt from a per-minute rate times expected minutes so role changes
show up quickly; a negative binomial for counts, a normal curve for big or signed stats like yards)
and 40% the recency-weighted **share of games over the line**, pulled toward 50% on short records.
Recent games count most (a game 20 back counts half). `npm run backtest` replays the ESPN logs
cached in `.cache/`, predicting each game from the games before it at a main line (median of the
last 10) and goblin- and demon-like lines, and scores each method. On 74,000 predictions the blend
beat the old hit count alone in every league (log loss 1.3% better in the NBA, 0.8% NHL, 0.3% NFL)
and fixed its habit of overrating demons (lines it called 25% hit 21% of the time; now 23%). History
is still weak evidence next to a market price: on 78 finished NBA games, mixing it in made the books'
price no more accurate. So it's shown beside the price and counts only where there isn't one.

## Same-game correlation (backtested)

Picks from one game aren't independent: a player's points and points + rebounds + assists nearly always
move together, and a quarterback's passing yards rise with his receivers'. The desk measures this from
ESPN box scores. Each stat becomes a normal score over the player's own games, and for every pair of stats
it pools a league-wide link for one player, teammates and opponents (17,560 player-games over two seasons,
in `src/lib/correlation-priors.ts`). For a specific pair it blends in the games those two actually shared
(Spearman, turned into a latent correlation), weighted n / (n + k) with k = 60 games for one player and 120
for teammates or opponents. Entries are priced with a Gaussian copula, so each pick keeps exactly the
market's chance and the links only change how often picks hit together: an exact bivariate normal for two
picks, numerical integration for three to six from one game, and inclusion-exclusion for the hit count.

`npm run backtest:corr` learns the links from games before 2026-08-01 and tests them on this season's games,
at lines set the way the history backtest sets them. Against treating picks as unrelated, on the four ways a
pair can land:

| Pairs | Log loss |
|---|---|
| One player's two stats | 3.9% better (NBA 4.4%, NFL 4.5%, NHL 0.8%) |
| Teammates | 0.07% better |
| Opponents | no change |

Where the desk said a same-player pair would both go over 31.4% of the time, they did 31.9%; treating them
as unrelated said 22.1%. Links between different players are real but small, so they move entry prices only
a little. PrizePicks says payouts can vary on same-game picks, so the desk shows the payout an entry needs
rather than assuming the standard one. `--write` rebuilds the pooled table from every cached game.

## Track record (is the market right?)

Everything on the desk assumes its chances are honest. The Track record tests that on lines you could
actually play. Each time the desk reads the cheat sheet (at most every 10 minutes, free), every
priced NBA, NFL and NHL line is saved to `.cache/track-YYYY-MM-DD.json` with its first and last price
before the game, how many times it was read, the books behind it and its payout type. Nothing is saved
after a game starts, and a price the desk has already read isn't counted twice. When PrizePicks moves a
line during the day, only the last number counts, so each player and stat is graded once.

Opening the page grades what's waiting: once a game should be over (NBA 3 hours after the start, NHL 3.5,
NFL 4), one ESPN lookup per player, 60 lines per request, until none are left. A player with no box score
30 hours on is void. A player ESPN can't find is left out, and so is a line still ungraded 3 days on (ESPN
down, say). Lines are graded as More, so a hit means the over won, and a line on the number is a push (left
out of hit rates). A line last priced by a sheet chance the desk has stopped using (Polymarket among its
sources, see How it prices) isn't scored.

What it shows, always from the side the desk favoured and by its counted chance:

- **Calibration:** lines in bands (50–52.5%, 52.5–55% and so on), what the desk said and how often they
  hit, with a 95% range (Wilson). On the diagonal, the desk is right.
- **Worth playing:** lines counted at 57.7% or better, the ones Pick of the Day and Best entry look for. If
  they hit at least that often, a standard 2-pick Power is profitable.
- **Moved lines:** lines whose price moved 3 points or more between the first and last reading. If they hit
  more often than the desk said, late moves keep going.
- **Did the books end up agreeing?** Their closing price on the same number, read with the nightly lesson,
  next to what the desk said: for lines the sportsbooks priced and for ones only the cheat sheet did. A close
  well below the desk's chance means the edge was never there, which shows long before results do.
- **What finished games have taught the desk:** the days read so far, and what they changed.
- **Sportsbooks or the cheat sheet:** on lines both priced, each alone and the two averaged, on log loss, and
  how often the favoured side hit when they agreed and when they didn't.
- **Player history:** when a line is graded, the desk also saves what the player's earlier games said (the
  history model above, from games before that one). The page compares the price alone, the price with history
  mixed in and history alone on log loss, and shows how often the favoured side hit when history agreed and
  when it didn't. If history ever helps, this is where it will show.

A hit rate needs a few hundred lines before it means much, which takes a couple of weeks of opening the
desk. Clearing the API cache keeps the saved lines.

## Is the desk any good?

The rules for answering that come from "How to Use Statistics to Win on Prediction Markets", and the pages keep to
them (`src/lib/evidence.ts`, `src/lib/proof.ts`):

- **Results are the weakest evidence, closing prices the strongest.** One pick's result swings by half a win, its
  closing price by a few points, so prices show a real edge in tens of picks where hits take thousands. The card on
  Results and Track record leads with where the sportsbooks had the desk's picks when the games started, against what
  they needed, and says "too early to tell" until 20 picks have a close and the average is two errors clear.
- **Luck is worked out, not guessed.** It says how often entries like these would do as badly or as well by chance,
  and how many picks it would take before hits alone could prove anything.
- **Every line is scored,** not only the picks: Brier score and log loss next to the closing prices' and a coin's,
  counting each game's lines as one test, since they rise and fall together.
- **Looking at many groups raises the bar.** With 20 stats side by side one looks special by luck, so a group only
  stands out past a stricter one (Bonferroni).
- **Every idea tested is listed, the failures included** (`src/lib/tested.ts`, shown on Track record). New rules are
  set on older games, written down, and tried once on games kept aside.
- **A record belongs to the rules that made it.** When the way picks are chosen changes, the count starts over and
  the older one is shown apart.

The first nights (Dec 16 to 20, 2026, by the older rules): 20 of 35 good picks hit where their chances said 19.7,
none of 4 entries did, which happens 46 times in 100, and the picks closed at 54.7 where they'd said 56.3. That's
why picks now need four books, a fresh number and a point to spare.

Four books held up on Dec 22. In 214 NBA games of last season that had no part in choosing the rule, the lines four
books or more liked at their own closing numbers said 58.8 and hit 58.7 (3,317 of them). At PrizePicks' numbers, a minute
before the start of 69 games this December, the likelier side said 51.4 and hit 51.3 with four or more (4,002 lines), and
said 52.3 and hit 45.5 with fewer (191). Of the first kind 2 were still good: PrizePicks catches up before the start,
so a good pick lasts minutes, and most lines are rightly a skip.

To be careful the desk counts a little less than four books say. Over 487 games that was about a point too careful on
good-looking numbers, but by 2.7 standard errors where 3 was asked for beforehand. So it stays, and each night's games
are added to the count (`plainLesson` in `src/lib/learn.ts`, shown on Track record).

## Every price, kept

A chance can only be checked later if everything behind it was kept. So each time the desk reads a league it saves what it
got (`src/lib/price-log.ts`, `src/lib/server/price-log.ts`): every sportsbook's prices, PrizePicks' board, the other apps'
lines, and what else the chances hang on, like the weights in Settings and what finished games have taught it. One read of the
NBA on a busy evening is 190 KB, and a day about 30 MB. They're in `.cache/prices`, a folder a day, for 400 days. The spare's
go after 85, as its terms ask, and what SportsGameOdds and OddsPapi say isn't kept.

`src/lib/moment.ts` turns one of those reads into what the desk made of it, and the live pages go through the same code. So
going over a night again gives what was on the page, not what a study thinks would have been.

## The morning after

Once a night's games are over the desk goes over all of it from the log (`npm run replay` does it by hand), and for every line
in every app it has: what it said when it first saw the line, five minutes later, and by the last prices before the start,
with what the player did, from ESPN's box scores (`src/lib/scorebook.ts`). That's a few thousand lines a night where the picks
are a handful, so it takes weeks, not seasons, to see whether 55 in 100 means 55. Track record shows it by app and by chance.

**The rules are locked** until 200 of their picks have been scored (`LOCK` in `src/lib/ideas.ts`). They used to change every
few days, so no version ever got a record of its own. A test holds them, and so do a few real evenings kept on the PC, which
every test run goes over again.

**Ideas run beside them.** Each has a name, a reason and a rule for which lines it would play, and every morning the night is
gone over as if it had been in charge. None of them touches a pick you see. To take over, an idea has to pass a bar set before
its first night: 200 picks, and 2.4 errors clear by the closing prices. Five are running since December 24, 2026: wait until a
pick has been good twice in a row, only picks the sportsbooks agree on closely, only ones Pinnacle or the exchanges like too,
only ones where the sportsbooks have another number than PrizePicks, and taking the sportsbooks' chance as it is.

**It checks itself** (`src/lib/night-check.ts`). Going over the night has to give the picks it noted at the time. PrizePicks'
numbers have to be the ones its free list had. Two sources have to agree on how each pick ended. And the chances have to have
come true within what luck does. It also mentions a gap in the prices before games, a pick that turned around and a night full
of one player. What it finds is on Track record, and on Results in Simple. A fault goes to your phone if alerts are on, and so
does it when prices stop coming for 15 minutes with a game near, or can't be saved. With the PC off or asleep nothing can say so.

## Changing it

```bash
npm run check      # types, lint, every test and a look for private things, all at once: about a minute
npm run try        # the desk with your changes, on a copy of what it has saved, without keys (-- --live, -- --empty)
npm run replay     # goes over saved nights with the rules as they are now (-- --day 2026-12-25, -- --evenings)
npm run ship       # puts what's committed on the phone app (-- --back for the build before, -- --push for GitHub)
```

`docs/` has what was decided and why: how the pages talk (`PRODUCT.md`), how ideas are tested (`RESEARCH.md`), what each source
allows (`DATA-SOURCES.md`) and how it's run (`OPERATIONS.md`). `CLAUDE.md` is the short version, which Claude reads first.

## Scripts

```bash
npm run dev        # development server
npm run build      # production build
npm run phone      # serve to your phone on Wi-Fi, passcode-locked
npm run backtest   # score the history model on the cached ESPN logs
npm run backtest:corr  # score same-game links on this season (--write rebuilds them)
npm test           # unit tests
npm run lint
npm run typecheck
```
