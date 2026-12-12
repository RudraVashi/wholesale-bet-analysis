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
   BetRivers 0.75). One-sided and stale prices never set fair value.
2. **Alt-line interpolation.** When no venue prices the exact PrizePicks line, fair
   value is interpolated in log-odds between the nearest priced lines on either side.
   It never extrapolates.
3. **PrizePicks legs** are scored as fair probability minus the per-leg break-even
   of the entry type you choose (official payout table: 2-pick Power 57.7%,
   6-pick Flex 54.2%). Goblin and demon payouts are unpublished, so those show a fair
   price but no edge. PrizePicks also marks many standard lines **odds-adjusted**
   (they pay differently from the table and the multiplier isn't published). Rows the
   free cheat sheet flags get an "adj. payout" marker; their edge assumes the standard
   payout, so check what the app pays.
4. **Straight bets** at each venue are priced against a fair value that leaves that
   venue out, after exchange fees (Kalshi's `0.07 × p × (1 − p)` by default).
5. **Entries** get exact Power/Flex EV for independent legs (Poisson-binomial), a
   multi-outcome Kelly stake, and warnings for same-game correlation.

## Pages

| Page | What it does |
|------|--------------|
| **Pick of the Day** (top of Board) | The standard line the market thinks is most likely to hit, among lines at or above the 2-pick break-even (57.7%) with two or more books agreeing and prices under an hour old. Plain-English reasons and risks, a best partner from another game, and the minimum 2-pick payout that makes the pair worth it (so odds-adjusted payouts can be judged). When nothing qualifies it shows a **lean** instead: the safest line two books agree on, marked as short of break-even. Each game day's first pick (and first lean) is locked into a track record you grade; a pick replaces that day's lean if its game hasn't started. |
| **Game lines** | Winners, spreads and totals for NBA, NFL, NHL and college games. Winners are priced by Kalshi and Polymarket (vig removed, both venues shown); spreads and totals come from Kalshi's ladders ("wins by over 8.5", "over 226.5"), read at any line between two quoted strikes (never extrapolated), with pushes on whole-number lines. Tap picks to build a combo, type your app's line and payout (1.96x, +150, 51¢), and see the chance it all hits, the break-even payout, EV per $1, any combo boost, the weakest leg, how each price has moved since you added it, and a warning when legs share a game. **I placed this** saves it to the Ledger, where it grades itself from Kalshi's final scores. |
| **Board** | Per league: source health (line age, price as-of time, credits), PrizePicks legs vs break-even, and +EV straight bets. Click a row for every price behind it. **Best entry** builds the strongest entry of your chosen type (e.g. 6-pick Flex) from every priced line (saved boards plus the free cheat sheet; two or more books, prices under an hour old, one pick per game by default; odds-adjusted lines left out unless you include them, since they pay less than the table), with its EV, chance of profit, the minimum payout that still makes it worth it when legs are odds-adjusted, and every entry type ranked. The "legs clearing" tile filters the table to those legs. |
| **Goblins & demons** | Every goblin (easier, pays less) and demon (harder, pays more) line from your saved boards and the cheat sheet, researched from two seasons of the player's game logs (ESPN, free): recency-weighted hit rate, last 10, this season, last season, head-to-head vs tonight's opponent, minutes or ice-time trend, rest, and plain-English reasons for and against. The desk chance blends that history with the books' no-vig price for the exact line (the market counts twice as much). Pick up to six and it shows the chance all hit and the smallest Power payout worth taking, since PrizePicks doesn't publish goblin and demon payouts. |
| **Slip** | Re-prices your legs (from saved boards or the cheat sheet), compares every entry type, shows the hit distribution and a Kelly stake. **Build best N** fills it with the N most likely priced picks for any sport, one per game by default, standard-payout lines only unless you include odds-adjusted ones. |
| **Ledger** | Logs bets with the fair value at placement; tracks EV, CLV, actual vs expected profit, CSV export. Game-line combos saved from Game lines grade themselves (leg by leg) from Kalshi's final scores; a pushed leg is flagged so you can enter what the app actually paid. Stored in your browser. |
| **Calculators** | Odds converter, two-way de-vig, EV/Kelly with fees, pick'em entry pricer. |
| **Settings** | Bankroll, Kelly multiplier, caps, de-vig method, venue weights, fees, credit reserve, cache. |

## Setup

```bash
npm install
cp .env.example .env.local   # add PRIZEPICKS_API_KEY
npm run dev                  # http://127.0.0.1:43127
```

The key is read only on the server (`src/lib/server/prizepicks-api.ts`, guarded by
`server-only`). It never reaches the browser, the cache or logs. `.env.local` is
gitignored.

## API credits

The Free plan has 100 credits a month. One board page (100 priced props) costs 5;
coverage, the payout table and the public cheat sheet (`/prizepicks-plays-today`, used by
Pick of the Day, read at most every 10 minutes) are free. Game lines come from Kalshi's and
Polymarket's public market data (free, keyless, no credits; cached 3 minutes). Player game logs come
from ESPN's public site JSON (free, keyless, unofficial; this season cached 3 hours, last season a month). So the desk never polls:

- Every response is cached in `.cache/` (gitignored); page loads read the cache.
- Refreshes are manual, reuse ETags (unchanged answers are free), and are held
  until the next price update (Free prices move every 5 minutes, 5–10 minutes behind).
- A refresh that would drop you below your reserve (default 10) asks first.

Each request sends a short `X-User-Request` task summary, which prizepicksapi.com
keeps for 35 days. Plans: <https://prizepicksapi.com/pricing>.

Routes that spend credits refuse cross-site requests, but the app has no login: do
not deploy it publicly without adding authentication.

## Scripts

```bash
npm run dev        # development server
npm run build      # production build
npm test           # pricing and ledger tests
npm run lint
npm run typecheck
```
