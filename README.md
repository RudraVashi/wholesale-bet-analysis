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
| **Pick of the Day** (top of Board) | The standard line the market thinks is most likely to hit, among lines at or above the 2-pick break-even (57.7%) with two or more books agreeing and prices under an hour old. Plain-English reasons and risks, a best partner from another game, and the minimum 2-pick payout that makes the pair worth it (so odds-adjusted payouts can be judged). Standard-payout lines come first: an odds-adjusted line is picked only when no standard one qualifies. The card shows the player's history against the line (last 10, this season, last season, head-to-head, home and away) and **game context**: the player's injury-report listing (red when out or doubtful, amber when questionable), tonight's venue with both teams' home/road records, teammates and opponents out, the week's player notes, and news flags worth a second look (suspension, personal matter, illness, playing-time limit, rest, trade talk, role change). When nothing qualifies it shows a **lean** instead: the safest line two books agree on, marked as short of break-even. Each game day's first pick (and first lean) is locked into a track record; a pick replaces that day's lean if its game hasn't started. NBA, NFL and NHL picks grade themselves from ESPN box scores once the game is over (hit, miss, push, or void when the player didn't play); anything else, or a correction, you set by hand. |
| **AI analyst** (under Pick of the Day) | Optional. Gemini (free tier) or Claude reads the desk's numbers for today's 30 best-priced lines, plus each player's injury report, notes and venue, and gives a second opinion: ranked picks with reasons and risks, a 2-pick idea, traps, or a pass. Every pick it makes is kept and graded from box scores, so the card shows its track record against what the market expected. Off until you add a key (see below). |
| **Game lines** | Winners, spreads and totals for NBA, NFL, NHL and college games. Winners are priced by Kalshi and Polymarket (vig removed, both venues shown); spreads and totals come from Kalshi's ladders ("wins by over 8.5", "over 226.5"), read at any line between two quoted strikes (never extrapolated), with pushes on whole-number lines. Tap picks to build a combo, type your app's line and payout (1.96x, +150, 51¢), and see the chance it all hits, the break-even payout, EV per $1, any combo boost, the weakest leg, how each price has moved since you added it, and a warning when legs share a game. **I placed this** saves it to the Ledger, where it grades itself from Kalshi's final scores. |
| **Board** | Per league: source health (line age, price as-of time, credits), PrizePicks legs vs break-even, and +EV straight bets. Click a row for the player's two-season history against that line (for the side worth playing) and every price behind it. **Best entry** builds the strongest entry of your chosen type (e.g. 6-pick Flex) from every priced line (saved boards plus the free cheat sheet; two or more books, prices under an hour old, one pick per game by default; odds-adjusted lines left out unless you include them, since they pay less than the table), with its EV, chance of profit, the minimum payout that still makes it worth it when legs are odds-adjusted, and every entry type ranked. The "legs clearing" tile filters the table to those legs. |
| **Goblins & demons** | Every goblin (easier, pays less) and demon (harder, pays more) line from your saved boards and the cheat sheet, researched from two seasons of the player's game logs (ESPN, free): recency-weighted hit rate, last 10, this season, last season, head-to-head vs tonight's opponent, home and away, minutes or ice-time trend, rest, the same game context as Pick of the Day, plain-English reasons for and against, and a streak check against the streak study. The desk chance blends that history with the books' no-vig price for the exact line (the market counts twice as much). Pick up to six and it shows the chance all hit and the smallest Power payout worth taking, since PrizePicks doesn't publish goblin and demon payouts. |
| **Slip** | Re-prices your legs (from saved boards or the cheat sheet), compares every entry type, shows the hit distribution and a Kelly stake. **Build best N** fills it with the N most likely priced picks for any sport, one per game by default, standard-payout lines only unless you include odds-adjusted ones. |
| **Ledger** | Logs bets with the fair value at placement; tracks EV, CLV, actual vs expected profit, CSV export. Game-line combos saved from Game lines grade themselves (leg by leg) from Kalshi's final scores; a pushed leg is flagged so you can enter what the app actually paid. Synced between your devices. |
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

## On your phone

```bash
npm run phone                  # builds, then serves on your Wi-Fi at port 43128
npm run phone -- --skip-build
```

It prints the address to open on your phone (same Wi-Fi) and a passcode. The first run creates a
6-digit `DESK_PASSCODE` in `.env.local`; change it there to sign every device out. The phone server is
locked (`src/proxy.ts`): every page and API route needs the passcode cookie, wrong guesses slow down after
five, and only icons and the app manifest are open so the home-screen icon works. `npm run dev` on the PC
stays unlocked.

On iPhone, Share → Add to Home Screen opens it full screen; on Android, ⋮ → Add to Home screen. Pages switch
to a tab bar and card lists on narrow screens.

The slip, ledger, Pick of the Day record, combo and settings sync through the desk (`/api/sync`, stored in
`.cache/sync-*.json`, which clearing the API cache leaves alone). Each item has a version number; edits go
up within a second, and other devices' edits come down on open, on focus and every 30 seconds. Bets and
picks merge by id, so nothing logged on either device is lost; the slip, combo and settings keep the latest
edit. The phone only works while the PC is on and running `npm run phone`.

If the phone can't connect: allow Node.js when Windows Firewall asks (private networks), make sure the PC's
Wi-Fi is set to a Private network, and use the address the script marks "try this one first".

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

The Free plan has 100 credits a month. One board page (100 priced props) costs 5;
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

Routes that spend credits refuse cross-site requests, but the app has no login: do
not deploy it publicly without adding authentication.

## Scripts

```bash
npm run dev        # development server
npm run build      # production build
npm run phone      # serve to your phone on Wi-Fi, passcode-locked
npm test           # pricing and ledger tests
npm run lint
npm run typecheck
```
