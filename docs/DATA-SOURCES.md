# Where the numbers come from, and what's allowed

Read this before asking a source for anything, and before keeping anything it said. How each one is used is in the README
(Extra books, API credits). All of it is for one person's own use: nothing is sold, passed on or shown to others, and since
the project is public, **no source's data goes into git**, only what was worked out from it.

| Source | What for | Free plan | Keeping it |
|---|---|---|---|
| **PropLine** | Comes first: PrizePicks' whole board, ten sportsbooks and exchanges, Underdog, Sleeper and Dabble in one answer | 1,000 requests a day, back at 6 PM Central. At most two whole leagues at once | For our own research, yes. It's what the price log is made of |
| **ParlayAPI** | PropLine's spare, after five minutes without it | 1,000 credits a month, back on the 1st (UTC). 3 a game | 90 days at most. The log drops it after 85, and the tests' evenings never have it |
| **SportsGameOdds** | When neither answers | 2,500 games a month | No copies: not in the price log or any archive. All of it goes within 30 days of giving up the account |
| **OddsPapi** | Pinnacle, tennis, PrizePicks' board when PropLine's gone | 250 requests a month, 3 seconds apart | Its terms couldn't be found, so nothing is kept |
| **PrizePicks API** | The last word on one line, and which sides can be played | 100 credits a month | Only the current board |
| **The free cheat sheet** | The most-played lines, when nothing else answers | Free, at most every 10 minutes | The lines the Track record scores |
| **ESPN** | Box scores, schedules, injuries | Free, no key | Yes |
| **ntfy** | Alerts | 250 a day | |
| **Gemini or Claude** | The AI analyst | Gemini has a free plan | What it said, to score it |

## Rules for each

**PropLine.** The desk that's running reads it every 2 to 3 minutes and needs both of the two requests it allows at once:
**never ask it for a whole league by hand while that desk is up**. One game is fine. Name the sportsbooks you want, and
never `kalshi`.

**ParlayAPI.** One account a person, only its documented endpoints, 21 or older when it's used for betting. Nothing of it may
be shown publicly, and its terms rule out working out where its prices come from. Always name the sportsbooks, without
`kalshi` and `polymarket`. An empty answer costs as much as a full one. It has some college football games twice, under
other names, so that isn't asked for.

**SportsGameOdds.** Each game in an answer counts once. After downloading by hand, set `sgo.used` in
`.cache/books-state.json` to what the account says, or the desk takes it for today's spending and stops reading.

**OddsPapi.** One request reads every league, so there's no reason to ask often.

**PrizePicks API.** Credits are for the desk, never for a test. The check before games may spend up to 3 a night by itself.
Every request carries an `X-User-Request` header that says what it's for (the `TASK` list in
`src/lib/server/prizepicks-api.ts`), with nothing personal in it.

**Kalshi.** Its terms allow its prices on its own site only. Don't download, keep, test or build on them, directly or through
someone else's feed, and don't write down a number worked out from them.

**A new source.** Read its terms before the first download: who may use it, for what, how long it may be kept, and whether
betting is allowed. Write the answer down here. If they can't be found, treat it as OddsPapi: read, don't keep. Then it
needs a yes: a new account, a key and anything that could cost money are the owner's to decide.

## Keys

They're in `.env.local`, which git ignores, and are read on the server only. Never print one, not in a log, an error or a
test. The answers of the sources' own account pages have personal details in them, so read the usage from them and show
nothing else.
