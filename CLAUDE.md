@AGENTS.md

# Edge Desk

Judges PrizePicks' lines (and Underdog's, Sleeper's and Dabble's) by what sportsbooks charge for the same thing, says
which few are worth playing, and keeps score of whether it was right. One person uses it, mostly on a phone. It never
places a bet.

Read the one you need before you start:

- `docs/PRODUCT.md`: how the pages talk and what was decided about them. For anything on a screen.
- `docs/RESEARCH.md`: how an idea is tested, what's been learned, the traps. For anything about which picks are good.
- `docs/DATA-SOURCES.md`: what each source allows. Before asking one for anything, or keeping what it says.
- `docs/OPERATIONS.md`: the two folders, the phone app, and what to do when something is stuck.
- `README.md`: how each part works, with the numbers behind it.

## Rules that don't bend

1. **The picking rules are locked** until 200 of their picks are scored (`LOCK` in `src/lib/ideas.ts`, held by a test
   and by real evenings). An idea for better picks goes in as an idea that runs beside them. Fixing a fault isn't a
   change of rules, but say which of the two it is.
2. **Never force a pick.** "Nothing is worth playing" is an answer. Asking for less so there's more to show isn't.
3. **Never show old data as fresh, and leave what isn't known empty.** Say when something was read.
4. **The project is public on GitHub.** No keys, passcode, alerts topic, addresses, personal details, saved prices or
   research data in git, not even in a commit that a later one undoes. `npm run check` looks for them.
5. **Nothing may cost money.** Free plans only. The desk that's running lives off the same allowances, so tests don't
   use them, and PrizePicks' credits never go on a test.
6. **Read a source's terms before the first download.** Kalshi's rule this use out: read, keep and build on nothing of it.
7. **The pages say it in plain words**: "58 in 100, needs 56". No EV, Kelly or de-vig outside Analysis.

## Working here

- `npm run check` before every commit: types, lint, every test and the look for private things, in about a minute.
- `npm run try` for the desk with your changes on a copy of what it has saved, without keys, at 127.0.0.1:43141. Click
  anything there. The real one's slip, bets, settings and alerts aren't for testing.
- `npm run replay` goes over the saved prices with the rules as they are now.
- `npm run ship` puts what's committed on the phone app. Adding `-- --push` sends it to GitHub, which needs a yes each time.
- A change isn't done until it has been seen working (the `verify` skill). A change to how lines are read or judged also
  gets a `/code-review` from a Claude that didn't write it.
- One task a chat. What gets decided goes into these files, and every idea that was tested into `src/lib/tested.ts`,
  the failures too.
