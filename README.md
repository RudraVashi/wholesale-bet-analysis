# Edge Desk

A personal +EV desk for player props. It prices every PrizePicks line against the
de-vigged market (FanDuel, BetRivers, Novig, Kalshi, Polymarket), shows which
PrizePicks legs clear your entry's break-even, finds mispriced straight bets at
the books and exchanges, sizes everything with fractional Kelly, and tracks your
results by closing-line value.

It is a research tool. It places nothing, and nothing here is betting advice.

## How it prices

1. **Fair value from the market, not from form.** For each line, every venue that
   quotes both sides is de-vigged (power method by default; exchanges use the
   bid/ask midpoint, skipped when the spread is over 15¢). The results are combined
   with venue weights you control (Novig 3, FanDuel 2, Kalshi 1, Polymarket 1,
   BetRivers 0.75) in log-odds. With three or more books, one whose price sits far from
   the rest (a book that hasn't moved, a mismatched market) keeps less of its weight the
   further out it is, and the line's detail names it. One-sided and stale prices never set
   fair value. With the optional free keys, six more sportsbooks and Pinnacle join the
   cheat sheet's prices (see Extra books below).
   **Old prices don't count.** A price counts for a third of the time left before the game
   when its book was last seen offering it, between 30 minutes and 3 hours (the rule the
   extra books already used). A paid-page price is last seen when the page was fetched; an
   extra-book price, when it was read. Prices past that are listed in the line's detail as
   "too old to count" and are left out of fair value and straight bets alike, so a
   6-hour-old paid page no longer sets a line's chance hours later.
2. **Alt-line interpolation.** When no venue prices the exact PrizePicks line, fair
   value is interpolated in log-odds between the nearest priced lines on either side.
   It never extrapolates.
3. **The counted chance.** PrizePicks sets standard lines near 50%, and the market agrees:
   across one day's 72 NBA standard lines its chance averaged 50.0%, give or take 1.7
   points, while books pricing the same line sat about 1.2 points apart. So when a line
   looks like it clears a 57.7% break-even, part of that is usually price noise, and
   picking the best-looking lines picks the ones whose prices erred upward. Each chance
   gets a noise estimate (how many books, how far apart, read at the line or between two
   numbers; books copy each other, so at most four count as independent), and the desk
   counts the expected true chance given that noise, with a heavy-tailed spread of true
   chances around 50%. Near the break-even that takes off about half a point for a crowd
   of books that agree and two or more for one or two that don't; a line many books put
   far from 50% keeps most of its edge. The free cheat sheet names its books but not their
   prices, so their spread is assumed (and measured against the extra books when they price
   it too). Goblins and demons aren't set near 50%, so they count the market's chance. The
   Board's edge, Pick of the Day, Best entry, same-game pairs, the slip's EV and the AI
   analyst all judge picks by the counted chance and show it next to the market's; closing
   line value and the Track record stay on the market's chance, since they test the market.
4. **PrizePicks legs** are scored as the counted chance minus the per-leg break-even
   of the entry type you choose (official payout table: 2-pick Power 57.7%,
   6-pick Flex 54.2%). Goblin and demon payouts are unpublished, so those show a fair
   price but no edge. PrizePicks also marks many standard lines **odds-adjusted**
   (they pay differently from the table and the multiplier isn't published). Rows the
   free cheat sheet flags get an "adj. payout" marker; their edge assumes the standard
   payout, so check what the app pays.
5. **Straight bets** at each venue are priced against a fair value that leaves that
   venue out, after exchange fees (Kalshi's `0.07 × p × (1 − p)` by default).
6. **Entries** get exact Power/Flex EV and a multi-outcome Kelly stake. Picks from
   different games are independent (Poisson-binomial); picks that share a game are
   priced with how they move together (see Same-game correlation below).

## Pages

| Page | What it does |
|------|--------------|
| **Pick of the Day** (top of Board) | The standard line the market thinks is most likely to hit, among lines at or above the 2-pick break-even (57.7%) with two or more books agreeing and prices under an hour old. Plain-English reasons and risks, a best partner from another game, and the minimum 2-pick payout that makes the pair worth it (so odds-adjusted payouts can be judged). Standard-payout lines come first: an odds-adjusted line is picked only when no standard one qualifies. The card shows the player's history against the line (last 10, this season, last season, head-to-head, home and away) and **game context**: the player's injury-report listing (red when out or doubtful, amber when questionable), tonight's venue with both teams' home/road records, teammates and opponents out, the week's player notes, and news flags worth a second look (suspension, personal matter, illness, playing-time limit, rest, trade talk, role change). When nothing qualifies it shows a **lean** instead: the safest line two books agree on, marked as short of break-even. Each game day's first pick (and first lean) is locked into a track record; a pick replaces that day's lean if its game hasn't started. NBA, NFL and NHL picks grade themselves from ESPN box scores once the game is over (hit, miss, push, or void when the player didn't play); anything else, or a correction, you set by hand. A pick locked without a partner gets a live one from another game, flagged when it's below the bar. Lines only on the free cheat sheet can go in the slip too. When picks are scarce, a note says why: how many of the lines the books price PrizePicks has marked odds-adjusted, and how good the best standard one is. **Beat the market:** the last price the desk sees before each game is kept as the pick's close, and the track record shows how often the market moved toward the pick (an early sign of good picks that needs far fewer games than a win-loss record). When the pick's price has moved 3 points or more since the desk first saw the line that day, the card says so: toward the pick under "Why this pick", away from it under "Watch out". |
| **AI analyst** (under Pick of the Day) | Optional. Gemini (free tier) or Claude reads the desk's numbers for today's 30 best-priced lines, plus each player's injury report, notes and venue, and gives a second opinion: ranked picks with reasons and risks, a 2-pick idea, traps, or a pass. Every pick it makes is kept and graded from box scores, so the card shows its track record against what the market expected. Off until you add a key (see below). |
| **Game lines** | Winners, spreads and totals for NBA, NFL, NHL and college games. Winners are priced by Kalshi and Polymarket (vig removed, both venues shown); spreads and totals come from Kalshi's ladders ("wins by over 8.5", "over 226.5"), read at any line between two quoted strikes (never extrapolated), with pushes on whole-number lines. Tap picks to build a combo, type your app's line and payout (1.96x, +150, 51¢), and see the chance it all hits, the break-even payout, EV per $1, any combo boost, the weakest leg, how each price has moved since you added it, and a warning when legs share a game. **I placed this** saves it to the Ledger, where it grades itself from Kalshi's final scores. |
| **Board** | Per league: source health (line age, price as-of time, credits), PrizePicks legs vs break-even, and +EV straight bets. **Grouped by game**, with a chip per game to show just that one: every game on the free cheat sheet is listed (top props, no credits), merged with the paid page and any game times you load into one line per prop (the newest number wins; a moved line says what it was). **Load every standard line · 1 cr** on a game reads up to 100 standard lines starting at its time, priced by the extra books (see API credits). Lines without a fair price are hidden unless you tick them in. Click a row for the player's two-season history against that line (for the side worth playing) and every price behind it. **Best entry** builds the strongest entry of your chosen type (e.g. 6-pick Flex) from every priced line (saved boards plus the free cheat sheet; two or more books, prices under an hour old, one pick per game by default; odds-adjusted lines left out unless you include them, since they pay less than the table), with its EV, chance of profit, the minimum payout that still makes it worth it when legs are odds-adjusted, and every entry type ranked. With one pick per game off, picks from the same game are priced with how they move together, and it never builds an entry with every pick on one team (PrizePicks needs two). The "legs clearing" tile filters the table to those legs. |
| **Goblins & demons** | Every goblin (easier, pays less) and demon (harder, pays more) line from your saved boards and the cheat sheet, researched from two seasons of the player's game logs (ESPN, free): the desk's history chance (see below), last 10, this season, last season, head-to-head vs tonight's opponent, home and away, minutes or ice-time trend, rest, the same game context as Pick of the Day, plain-English reasons for and against, and a streak check against the streak study. The desk chance blends that history with the books' no-vig price for the exact line (the market counts twice as much). When no book prices the exact line but one prices another line for the same player and stat, the desk reads the market's view off that line (marked ≈) the way books price their own alternate lines: it finds the average the market implies there and applies it at the alt line with the player's own spread (counted 1.5 times history). Pick up to six and it shows the chance all hit and the smallest Power payout worth taking, since PrizePicks doesn't publish goblin and demon payouts. |
| **Esports** | CS2, Valorant and other esports lines. No book prices esports props, so this doesn't price them: it tracks PrizePicks itself. For each line, where it opened, where it is now, how many times it moved, and the pick count PrizePicks reports (and its change over the last hour), with a summary of how many lines moved and whether the moved ones drew more picks. "Watch" flags lines drawing as many picks as the ones already moved, still at their opening number (the count doesn't say which side). Every check is kept for two weeks, so you can see how lines closed. Checks are manual: 1 credit per game with lines, nothing when there are none. |
| **Slip** | Re-prices your legs (from saved boards or the cheat sheet), compares every entry type, shows the hit distribution and a Kelly stake. **Results:** once games start, each leg grades itself from ESPN box scores (NBA, NFL, NHL; free) with the player's number, and a Results card shows hits so far, what the entry pays as Flex or Power (voided legs shrink it the way PrizePicks does), whether it's still alive, and buttons to log the result to the ledger or clear the slip. Pregame numbers fold away once every game has started. **Payout check:** type the payout the PrizePicks app shows for the same picks as a Power play and it says whether that's worth it (and the smallest payout that is), since PrizePicks doesn't publish what odds-adjusted lines pay. **Build best N** fills it with the N most likely priced picks for any sport, one per game by default, standard-payout lines only unless you include odds-adjusted ones. **Same-game links:** picks that share a game are priced with how they move together, and a card shows each linked pair's both-hit chance next to the unrelated one. A warning shows if every pick is on one team, which PrizePicks doesn't allow. |
| **Ledger** | Logs bets with the fair value at placement; tracks EV, CLV, actual vs expected profit, CSV export. Game-line combos saved from Game lines grade themselves (leg by leg) from Kalshi's final scores; a pushed leg is flagged so you can enter what the app actually paid. PrizePicks entries logged from the slip grade themselves too, leg by leg, from ESPN box scores. Synced between your devices. |
| **Track record** | Every line the free cheat sheet prices is saved while the desk is open and graded from ESPN box scores after the game (NBA, NFL, NHL; free, no credits), to check the number everything else rests on: do the market's chances come true? A calibration chart and table by price band, with 95% ranges; how often lines priced at the 2-pick break-even or better hit; whether lines the market moved on keep going; whether the player's own history adds anything to the market; and breakdowns by league, side, books behind the price, payout type and stat. Filter by days, league, books and standard payout. See below. |
| **Same-game pairs** | Pairs of picks from one game that tend to hit together, priced with how they move together. Opponents make a 2-pick Power on their own; teammates come with the likeliest pick from another game, since PrizePicks needs two teams. Each shows the both-hit chance next to the unrelated one, the payout the entry needs to be worth playing, and its EV at the standard payout. One player's stats together (Stacks) are listed apart without an EV, because PrizePicks sets their payout. Free (ESPN box scores). |
| **Players** | Search anyone with a line up, across every saved board, the cheat sheet, goblins and demons, and esports. One page per player: every prop with both sides priced and add-to-slip buttons, two seasons of history against any line, their goblins and demons, and their esports lines. Free. |
| **Guide** | A two-minute start for new users: the one number that matters, a routine, what costs credits, and honest expectations. The Board shows a dismissible pointer to it on each device's first visit. |
| **Calculators** | Odds converter, two-way de-vig, EV/Kelly with fees, pick'em entry pricer. |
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
gitignored. The optional keys (`SPORTSGAMEODDS_API_KEY`, `ODDSPAPI_API_KEY`, the AI
analyst's) follow the same rules.

## On your phone

```bash
npm run phone                  # builds, then serves on your Wi-Fi at port 43128
npm run phone -- --skip-build  # (it clears stale dev type files before building)
```

It prints the address to open on your phone (same Wi-Fi) and a passcode. The first run creates a
6-digit `DESK_PASSCODE` in `.env.local`; change it there to sign every device out. The phone server is
locked (`src/proxy.ts`): every page and API route needs the passcode cookie, wrong guesses slow down after
five, and only icons and the app manifest are open so the home-screen icon works. `npm run dev` on the PC
stays unlocked.

On iPhone, Share → Add to Home Screen opens it full screen; on Android, ⋮ → Add to Home screen. Pages switch
to a tab bar and card lists on narrow screens.

The slip, ledger, Pick of the Day record, combo and settings sync through the desk (`/api/sync`, stored in
`.cache/sync-*.json`, which clearing the API cache leaves alone, like the track record's `.cache/track-*.json`). Each item has a version number; edits go
up within a second, and other devices' edits come down on open, on focus and every 30 seconds. Bets and
picks merge by id, so nothing logged on either device is lost; the slip, combo and settings keep the latest
edit. The phone only works while the PC is on and running `npm run phone`.

If the phone can't connect: allow Node.js when Windows Firewall asks (private networks), make sure the PC's
Wi-Fi is set to a Private network, and use the address the script marks "try this one first".

## Extra books (optional, free keys)

The free cheat sheet usually prices a line with one or two books. Two free APIs add more for the same
PrizePicks lines:

| Source | Key | Books | Free plan |
|--------|-----|-------|-----------|
| [SportsGameOdds](https://sportsgameodds.com) | `SPORTSGAMEODDS_API_KEY` | DraftKings, FanDuel, Caesars, BetMGM, ESPN BET, Bovada | 2,500 objects a month (each game in an answer counts once), prices updated every 10 minutes |
| [OddsPapi](https://oddspapi.io) | `ODDSPAPI_API_KEY` | Pinnacle (the sharpest book) | 250 requests a month; one request reads every league |

Add either key to `.env.local` and restart. Both plans stop at their limit and never charge.

**How they're used.** NBA, NFL, NHL and college football props (SportsGameOdds), and NBA, NFL, NHL and
college basketball (OddsPapi; Pinnacle rarely prices college props). Only a book's price at the exact
PrizePicks number counts, with both sides quoted, from a game that hasn't started; names and stats are
matched to PrizePicks' (NHL "Goals" is SportsGameOdds' `points`, "any touchdown" is over 0.5, and so on).
Each book is de-vigged like the others and weighted by your venue weights (Pinnacle 3, DraftKings 2,
Caesars, BetMGM and ESPN BET 1, Bovada 0.75 by default; the server uses the weights last synced from your
devices). Books the cheat sheet already used aren't counted twice. On a standard line the side with the
higher combined chance is shown; goblins and demons stay More. A line the free sheet doesn't price can
be priced by the extra books alone, and then it shows their read time, not the sheet's. The Board adds
their quotes to its own (marked SGO or OddsPapi in a row's prices) and counts them toward fair value, but
never offers them as straight bets, since they're read every 30 minutes to 3 hours; a book the PrizePicks
API already quotes for the row (FanDuel) keeps the API's price.

**When they're read.** Only while the desk is open (a page load asks; nothing polls), only leagues with
cheat-sheet lines for games in the next 12 hours, and only when the last read has gone stale: a read counts
for a third of the time left before the game, between 30 minutes and 3 hours. Reads are at least 20
minutes apart, one at a time, and paced so the month lasts: each day gets an even share of what's left,
with a reserve (100 SportsGameOdds objects, 10 OddsPapi requests) held back. **Settings → Data: extra
books** shows each source's usage (read from the source itself), when each league was read, the next
read, and errors, and has **Read now** (skips anything read in the last 10 minutes). Reads are cached in
`.cache/books-*.json`; clearing the API cache keeps them.

**Checking they help.** Books copy each other, so seven books aren't seven opinions. The Track record
keeps the sheet's chance and the extra books' apart for every line both priced and, once graded, compares
them and the combined price on log loss. Market moves (Pick of the Day's note, the Track record's moved
lines) compare the sheet's own books only, so books joining never reads as a move.

## AI analyst (optional)

The **AI analyst** card under Pick of the Day sends today's 30 best-priced lines to an AI: Gemini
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

The Free plan has 100 credits a month. One board page (100 priced props) costs 5; an esports check costs 1 per game with lines (a compact read of up to 100);
coverage, the payout table and the public cheat sheet (`/prizepicks-plays-today`, used by
Pick of the Day, read at most every 10 minutes) are free. Game lines come from Kalshi's and
Polymarket's public market data (free, keyless, no credits; cached 3 minutes). Player game logs come
from ESPN's public site JSON (free, keyless, unofficial; this season cached 3 hours, last season a month; grading a finished Pick of the Day refetches that player's log at most every 15 minutes). Game context (injury report, scoreboard with home/road records, player notes) also comes from ESPN: injuries and the scoreboard are cached 20 minutes per league, notes 30 minutes per player, and a copy up to 12 hours old is shown, with its time, if ESPN is down. So the desk never polls PrizePicks:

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
CFB), and their fair price comes from those books at the exact number, once a read is recent enough
to use. Further pages are 1 credit each (up to 5 per game time); reloading re-reads the same pages,
and unchanged pages are free 304s. Loaded game times are kept until 6 hours after they start.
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
is still weak evidence next to a market price, which is why the market counts more wherever there is one.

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

Everything on the desk assumes the books' no-vig chances are honest. The Track record tests that on lines
you could actually play. Each time the desk reads the cheat sheet (at most every 10 minutes, free), every
priced NBA, NFL and NHL line is saved to `.cache/track-YYYY-MM-DD.json` with its first and last price
before the game, how many times it was read, the books behind it and its payout type. Nothing is saved
after a game starts, and a price the desk has already read isn't counted twice. When PrizePicks moves a
line during the day, only the last number counts, so each player and stat is graded once.

Opening the page grades what's waiting: once a game should be over (NBA 3 hours after the start, NHL 3.5,
NFL 4), one ESPN lookup per player, 60 lines per request, until none are left. A player with no box score
30 hours on is void. A player ESPN can't find is left out, and so is a line still ungraded 3 days on (ESPN
down, say). Lines are graded as More, so a hit means the over won, and a line on the number is a push (left
out of hit rates).

What it shows, always from the side the market favoured:

- **Calibration:** lines in price bands (50–52.5%, 52.5–55% and so on), what the market said and how
  often they hit, with a 95% range (Wilson). On the diagonal, the market is right.
- **Priced at 57.7% or better:** the lines Pick of the Day and Best entry look for. If they hit at least
  57.7%, a standard 2-pick Power is profitable.
- **Moved lines:** lines whose price moved 3 points or more between the first and last reading. If they hit
  more often than their last price, late moves keep going.
- **Player history:** when a line is graded, the desk also saves what the player's earlier games said (the
  history model above, from games before that one). The page compares the market alone, the desk's blend
  and history alone on log loss, and shows how often the favoured side hit when history agreed and when it
  didn't. This tests the blend's weights on real lines, not just the backtest.
- **Extra books:** with the optional keys, the cheat sheet's books alone, the extra books alone and both
  together, on log loss, and how often the favoured side hit when the two agreed and when they didn't.

A hit rate needs a few hundred lines before it means much, which takes a couple of weeks of opening the
desk. Clearing the API cache keeps the saved lines.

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
