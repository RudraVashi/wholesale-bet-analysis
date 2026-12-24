---
name: verify
description: See a change to Edge Desk working before calling it done. Runs the checks, looks at the pages on a copy of real data at phone size in both views, and goes over real evenings when the change touches how lines are read or judged. Use after any change to this project's code, before it's committed, shipped or reported as finished.
---

# See it working

A passing test says the code does what its author thought of. Most faults here were found by looking at a real evening, so
do that too. Say afterwards what you looked at, and what you couldn't.

## 1. The checks

`npm run check`. All of it has to pass. A test that fails on the locked rules or a real evening means the change alters what
the desk picks: that's either a fault being fixed (say why, then `npm run replay -- --accept`) or something that belongs
next to the rules as an idea (`docs/RESEARCH.md`).

## 2. What the change touches

**A page.** Start the `try` server (`.claude/launch.json`; `npm run try` in a terminal). It's a copy of the desk's real data
without keys, so click everything.

- 375 pixels wide first, then wide. Simple and Analysis.
- Each state it can be in: picks to play, nothing worth playing, still loading, a source that's down, `-- --empty`.
- Read it as someone who doesn't bet: is the answer first, does it say when it was read, does anything reassure under a
  "don't play"? `docs/PRODUCT.md` has the rest.
- The browser's console has no errors.

**How lines are read or judged.** `npm run replay -- --evenings` goes over the evenings kept on this PC and prints every
line that comes out differently. Explain each one before going on. Where the code is slower than before, time a built copy,
not the dev server.

**A source.** Its answers change without notice: test one that's empty, one that's cut short, a refusal, and one that takes
too long. Look up what it allows in `docs/DATA-SOURCES.md` before asking it for anything real.

**Saved data.** What was saved by the version before has to be read by this one, and the other way round: the two desks
aren't updated at the same moment.

**Alerts.** Never send a test one to the real topic. The tests in `src/lib/server/alerts.sending.ts` take the place of it.

## 3. Before it ships

A change to how lines are read or judged gets a `/code-review` from a Claude that didn't write it. Fix what's real, then run
the checks once more.
