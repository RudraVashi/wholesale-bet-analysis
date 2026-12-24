---
name: test-idea
description: Test an idea for better picks, or a question about how prices behave, the way this project does it. The bar is written down first, it's tried once on games nobody has looked at, and it's noted whichever way it comes out. Use when someone suggests a new rule, filter, source or signal for Edge Desk's picks, or asks whether something would have worked.
---

# Test an idea

Read `docs/RESEARCH.md` first. Most ideas fail, and that's a good result: it's one less to wonder about.

1. **Has it been tried?** Look through `src/lib/tested.ts`. If it's there, say what came out and stop, unless there's a
   reason it would be different now.
2. **What kind is it?**
   - *Which picks to take*: add it to `IDEAS` in `src/lib/ideas.ts` with today's reason and tomorrow's date. It runs next
     to the locked rules from then on and Track record shows how it does. Nothing else to do but wait.
   - *How prices behave*: go on below.
3. **Write down, before looking at anything**: the question in one sentence, what would count as yes, which games it's
   worked out on, and which others it's tried on once. Send that along with the result later.
4. **Is the data there, and allowed?** The price log (`npm run replay`, `src/lib/server/price-log.ts`) first: it's real,
   it's free, and it has every price the desk saw. For anything else read `docs/DATA-SOURCES.md`. Never spend what the
   running desk lives on.
5. **Work it out, then look once** at the games kept aside. Measure by the closing prices of four or more sportsbooks,
   with errors by game. Give hits as well.
6. **Try to break it.** Is it one night, one player, one sportsbook? Are players who sat out in there? Does it hold for
   both halves of the games?
7. **Note it** in `src/lib/tested.ts`, kept or not, with the numbers, the date and how many games. If the bar wasn't met
   the answer is no, however close.
