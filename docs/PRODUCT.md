# How the desk talks, and what was decided

Every rule here came from something that went wrong or was asked for. The reason stands next to it, so you can tell when
it no longer holds. How each page works is in the README.

## What it's for

One person opens it on a phone, wants to know whether anything is worth playing right now, opens the app that has it, and
puts the entry in by hand. Numbers go fast: a third of the good ones are gone within 3 minutes. So the answer comes first,
the button to the app is next to it, and everything else is a tap away.

It places nothing, and it never says a pick will win.

## Two views

| | Simple (what everyone starts with) | Analysis |
|---|---|---|
| For | what to play and what to skip | every price, chance and margin |
| Says | "58 in 100, needs 56", "every $10 comes back as about $9.40" | EV, Kelly, closing-line value, de-vig, each with its meaning a tap away |

- **Every new feature needs a decision for both views**, even if that's "not in Simple".
- **Both read the same hooks** in `src/lib/client/`. A number worked out twice is a number that will disagree with itself.
- The switch is remembered on each device, not synced.

## Words

- **The answer, then the reason.** Play it, skip it, or check what it pays. Then why.
- **Counts, not percentages or jargon**: "hits about 54 in 100". If a betting term can't be avoided, say what it means in
  the same sentence.
- **Say plainly when nothing is worth playing**, and when to look again. Nothing reassuring may sit under a "don't play":
  no green tick, no "nothing to fix".
- **Say when a number was read.** Old data says it's old. What isn't known is left out, never guessed.
- **They/them for every player.**
- Short sentences, no exclamation marks, nothing that sells.

## Picks

- **Never force one.** More to show comes from looking at more lines, or sooner, not from asking for less. When "everything
  is a skip" was first complained about, the skips turned out right: the 378 normal lines of those nights were expected to
  win 194.4 times on the side the desk leaned to, and won 194.
- **A pick keeps its side.** Prices cross 50-50 all day, and a pick that was Less at noon showed as More in the evening
  after it had been played. The desk remembers the side it showed at 51.5 or more and keeps to it until the other one
  reaches 55. A pick on the slip or in an open entry always stays on the side it was taken. When one has sunk or turned
  it says "Was Less at 12:33 PM" (`src/lib/shown.ts`).
- **One row a player.** Their other good picks fold under it: they mostly hit or miss together. One night every good pick
  was the same player's.
- **Three picks, unless another size is a quarter better** (`bestSize` in `src/lib/plain.ts`). Each has to hit 55.0 in
  100 there, against 57.7 in a pair and 56.2 in a four. Never fill up to three with a weak one: three at 54 give back 94.5
  cents on the dollar.
- **Someone who asks for five picks gets five.** When a preference (a normal payout, different games) can't be kept, bend
  it and say so. Returning two without a word is a fault.
- **Players who may sit out** stay out of every builder, and are named where they're already on the slip.
- **"Closest to good enough" loses money over time**, about 17 cents on the dollar for a pair. It says so wherever it's shown.
- **A good number that's gone** says what it was changed to and when, and how often it hits there. Otherwise it looks like
  the desk got it wrong.

## "I played it"

All the results depend on this button, so it always means the picks that were opened or sent to the phone, never whatever
the page shows by then. Hence "Did you play this pair?" and "Sent to your phone today". An entry that's been played stays
named at the top of Picks, and nobody in it is suggested again.

## Player history

- **From ESPN's box scores only** (`src/lib/recent.ts`, `useRecent`). The free cheat sheet's own counts were wrong for 86
  of 191 lines.
- **What the player did, then what that means for the pick**: "Went over 19.5 in 9 of the last 10 games", with the
  numbers. Never "won 1 of the last 9" for a Less.
- It's shown, and it doesn't change a chance: the price already knows. Hot streaks hit 71 of 139.

## Looks

- Dark gray, one soft green, nothing saturated: a bright version was called an eyesore. The colors are tokens in
  `src/app/globals.css`. Use those and check the contrast of text.
- Four buttons at the bottom of a phone: Picks, My slip, Results, More.
- Look at every change 375 pixels wide, in both views, **with a real evening's data**. Made-up evenings hid what real data
  showed within a minute: a note that read like a flip, and no button for the entry the phone had just been told about.

## Alerts

Off until turned on. Only something that can be played as it is: 12 a day at most, 3 of them for each app besides PrizePicks
and those 3 hours apart, none between 11 PM and 9 AM Central, and never the other side of a pick that's been played. How an
entry did comes once its games are over, never with how much was put in. The name they go to is all that keeps them private:
never print it, log it or save it anywhere else.
