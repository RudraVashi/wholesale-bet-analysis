# Running it, changing it, updating the phone app

## Two copies of the project, one inside the other

| Folder | Branch | What it's for |
|---|---|---|
| the inner one | `pro-desk` | where changes are made. Its desk for the PC is `npm run dev`, port 43127 |
| the one around it | `main` | what the phone app runs from, port 43128, day and night |

The outer one gets the inner one's commits through its remote called `nested`, and only the outer one sends to GitHub
(`origin` there). The inner one's own `origin` is another service: **never push to it**.

Both desks live off the same free allowances, so the inner one uses the outer one's saved data (`DESK_SHARED_DIR=../.cache`
in its `.env.local`): prices, the credit count, the check before games, alerts, which side of a pick was shown, the price
log, the scored nights. Each has its own slip, bets, settings and track record (`sync-*`, `track-*`).

**Only the phone app can be counted on to be up**, so what has to happen by itself (looking before games, alerts, going over
the night) happens there. Whichever desk looks first does it, once.

## From a change to the phone

1. **`npm run check`**: types, lint, every test and a look for private things, all at once. About a minute.
2. **`npm run try`**: the desk with the change, on a copy of what it has saved and with no keys, at 127.0.0.1:43141. The
   copy's slip, bets and settings are its own, so click anything. `-- --live` gives it PropLine's key, `-- --empty` nothing
   saved at all, as on a new PC. Don't open Games there or run it next to a build: memory is short.
3. **Commit**, with a message that says what changes for the person using it, and why.
4. **`npm run ship`**, when the update was asked for. It checks (unless that very commit has passed), merges into the outer
   `main`, builds next to the build that's running, tries every page of it with no keys and nothing saved, and has the phone
   app change over. That's away for a few seconds, and goes back by itself if the new build doesn't start. About three
   minutes in all.
   - `npm run ship -- --back` puts the build before it back.
   - `npm run ship -- --push` also sends `main` to GitHub, after going through every line of every commit for private
     things. **Each push needs a yes.** What's been pushed is public for good.
   - When the packages changed it stops and says what to do by hand.

The phone app keeps two builds, `.next-a` and `.next-b`. `.cache/phone-build.json` says which should run, and
`.cache/phone-live.json` which one does (`scripts/phone.mjs`).

**Leave the running phone app alone** otherwise: don't stop it, build into its folder, or change its saved files. Don't read
what its tab says either: the passcode is at the top.

## What it does by itself

| When | What |
|---|---|
| Every 3 minutes by day, 2 with a game near, 20 at night | Reads prices and boards, keeps each read in the price log, looks for something worth playing, and tells the phone |
| Prices stop for 15 minutes with a game near | Tells the phone, once an hour at most |
| Prices can't be saved for 15 minutes | Says so on Track record and tells the phone, once a day |
| Once a night's games are over | Says how the entries did |
| The morning after | Goes over the whole night from the log, scores every line, checks itself, and says so if something's wrong |

None of it happens while the PC is off or asleep, and nothing can say so then. It sleeps by itself when it isn't plugged in.

## When something's stuck

- **The phone app doesn't open.** It runs in a terminal that belongs to another app, and goes down with it. In the outer
  folder: `npm run phone -- --skip-build`.
- **Pages of `npm run dev` reload over and over**, or stay blank with `Compiled in 0ms` in the log. A build ran in the same
  folder meanwhile. Stop it, delete `.next/dev`, start it again. `ship` and `try` have folders of their own, so they don't
  cause it.
- **`npm run dev` uses a lot of processor and answers nothing.** What started it is gone, and it can't write its log
  (`EPIPE`). Stop it and start it again.
- **Everything is slow.** Look at free memory first. One heavy thing at a time: a build, a test run or a test server.
- **No prices.** Settings → Data says when each source was read and what it answered. PropLine has had bad evenings around 6 PM
  Central, when its day begins: the spare steps in after five minutes.
- **A pick looks wrong.** First look at when PrizePicks changed the number (`since` in `.cache/books-propline-board.json`).
  Mostly it moved a minute ago.
- **A test of the rules or of a real evening fails.** The change alters what the desk picks. If that's a fault that got
  fixed, say so in the commit and take the new answers with `npm run replay -- --accept`. If not, see `docs/RESEARCH.md`.

## Where things are

| | |
|---|---|
| `src/lib` | The thinking, all of it pure and tested: prices, picks, entries, scoring |
| `src/lib/pricing` | From sportsbooks' prices to a chance |
| `src/lib/moment.ts` | One look: everything known at a moment, and what the desk makes of it. Live pages and replays both use it |
| `src/lib/server` | Reading sources, saving, alerts, the check before games |
| `src/lib/client` | What the pages read. Both views use the same hooks |
| `src/components`, `src/app` | The pages |
| `scripts` | The commands above |
| `.cache` | Everything saved. Never in git |
