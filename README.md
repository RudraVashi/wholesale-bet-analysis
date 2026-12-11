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
| **Pick of the Day** (top of Board) | The standard line the market thinks is most likely to hit, among lines at or above the 2-pick break-even (57.7%) with two or more books agreeing and prices under 30 minutes old. Plain-English reasons and risks, a best partner from another game, and the minimum 2-pick payout that makes the pair worth it (so odds-adjusted payouts can be judged). Shows "No pick today" when nothing qualifies. Each game day's first pick is locked into a track record you grade. |
| **Board** | Per league: source health (line age, price as-of time, credits), PrizePicks legs vs break-even, and +EV straight bets. Click a row for every price behind it. |
| **Slip** | Re-prices your legs, compares every entry type, shows the hit distribution and a Kelly stake, auto-builds the best N legs. |
| **Ledger** | Logs bets with the fair value at placement; tracks EV, CLV, actual vs expected profit, CSV export. Stored in your browser. |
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
Pick of the Day, read at most every 10 minutes) are free. So the desk never polls:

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
