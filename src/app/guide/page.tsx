import type { Metadata } from "next";
import Link from "next/link";
import { Headline } from "@/components/simple/parts";
import { HitBar } from "@/components/simple/ticket";
import { VerdictChip } from "@/components/simple/verdict";
import { barsFrom, needInHundred, VERDICT_MEANS, type Verdict } from "@/lib/plain";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "How it works" };

/** What one pick of a standard 2-pick Power needs to break even, and of a 3-pick to come out a little ahead. */
const { need: NEED, trio: TRIO } = barsFrom(FALLBACK_PAYOUTS, DEFAULT_SETTINGS.minEdge, DEFAULT_SETTINGS.minEv);

/** A page or button by the name it has in the view you're in. */
function Say({ simple, analysis }: { simple: React.ReactNode; analysis: React.ReactNode }) {
  return (
    <>
      <span className="only-simple">{simple}</span>
      <span className="only-analysis">{analysis}</span>
    </>
  );
}

const B = ({ children }: { children: React.ReactNode }) => <span className="font-bold text-[var(--fg)]">{children}</span>;
const OutLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a className="link" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);
const To = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link className="link" href={href}>
    {children}
  </Link>
);

function Part({ title, id, className, children }: { title: string; id?: string; className?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={cn("scroll-mt-16 rounded-xl bg-[var(--panel)] px-[18px] py-5 sm:px-6", className)}>
      <h2 className="heading">{title}</h2>
      <div className="mt-2.5 max-w-[66ch] space-y-3 text-[15px] leading-relaxed text-[var(--fg-muted)]">{children}</div>
    </section>
  );
}

const STEPS: [string, React.ReactNode][] = [
  [
    "Set your budget once",
    <>
      In <To href="/settings">Settings</To>, put in only money you can afford to lose. The desk never suggests more than a small slice of it on one entry, and it
      can warn you when you reach a weekly limit.
    </>,
  ],
  [
    "Let it look for you",
    <>
      <Say
        simple={
          <>
            Open <To href="/">Picks</To>. The answer is at the top: what to play, or that there&apos;s nothing good yet. All day the desk goes through
            everything PrizePicks has up every few minutes, by itself. Good numbers can be gone just as fast, so let it{" "}
            <To href="/settings#alerts">send an alert to your phone</To> when it finds one. If nothing comes, there was nothing worth betting that day.
          </>
        }
        analysis={
          <>
            Open the <To href="/">Board</To>. Pick of the Day is at the top, and it says so when nothing is good enough. <To href="/good-picks">Good picks</To> has
            every line that clears a 3-pick&apos;s bar, in every sport. With a PropLine key the desk reads PrizePicks&apos; whole board and the sportsbooks every
            few minutes from 8 AM Central, by itself, and can <To href="/settings#alerts">send an alert to your phone</To>. If nothing comes, there was nothing
            worth betting that day.
          </>
        }
      />
    </>,
  ],
  [
    "Put them in the app yourself",
    <>
      <Say
        simple={
          <>
            Tap <B>Open in PrizePicks</B> under the picks. The desk can&apos;t place anything, so you enter them, and pay, in the app. Check each number first: if the
            app has another one, that pick is off. Then check what it says the entry pays. If it&apos;s less than the desk said, skip it.
          </>
        }
        analysis={
          <>
            The desk can&apos;t place anything. Before you pay, check each number: if the app has another one, that pick is off. Then check what the app says the entry
            pays. If it&apos;s less than your <To href="/slip">slip</To> expects, type it in there and the desk tells you if it&apos;s still enough.
          </>
        }
      />
    </>,
  ],
  [
    "Say that you played it",
    <>
      <Say
        simple={
          <>
            Tap <B>I played it</B>. It scores itself after the games, keeps your total in <To href="/ledger">Results</To>, and with alerts on your phone tells you how it did.
          </>
        }
        analysis={
          <>
            Press <B>Log entry to ledger</B> on the slip. It scores itself after the games and adds up in the <To href="/ledger">Ledger</To>.
          </>
        }
      />{" "}
      Scoring is free and covers the NBA, NFL and NHL, and games won in tennis.
    </>,
  ],
  [
    "Got picks of your own?",
    <>
      Put them on{" "}
      <To href="/slip">
        <Say simple="My slip" analysis="the slip" />
      </To>
      . It tells you whether they&apos;re worth playing together, and looks for hurt players, for numbers PrizePicks has changed, and for money you already have on the same
      games.
    </>,
  ],
];

const TRAPS: [string, string][] = [
  ["“He's hit it 8 times out of 10.”", "The sportsbooks know that too, and it's already in their price. A hot streak on its own tells you very little."],
  [
    "Adding picks for a bigger payout",
    "Every pick you add is one more that can miss. Six picks that each hit half the time all hit about once in 64 tries.",
  ],
  ["Goblins, because they look safe", "They hit more often, but they pay less. They're only worth it if the payout is high enough, and the desk tells you how high."],
  ["Playing because a game is on", "There's another one tomorrow, and waiting costs nothing."],
  ["Several entries on the same games", "They win and lose together, so it's really one bigger bet. The desk counts them as one when it says how much to put on."],
  ["Betting more to win it back", "The next pick doesn't know what you lost. Decide the amount before you start, and stop there."],
];

const PAGES: [string, string, string][] = [
  ["/", "Board", "Today's lines for one sport, priced by the books, with Pick of the Day and the best entry."],
  ["/good-picks", "Good picks", "Every line that's good enough right now, in every sport, and how the earlier ones did."],
  ["/apps", "Other apps", "Underdog's, Sleeper's and Dabble's lines against the sportsbooks' prices, at what each app pays."],
  ["/games", "Game lines", "Winners, spreads and totals from Kalshi and Polymarket, and a combo checker."],
  ["/slip", "Slip", "Price an entry, check it right before you play it, and see how it did."],
  ["/ledger", "Ledger", "Every bet you save: profit, expected profit, and whether you beat the closing price."],
  ["/alts", "Goblins & demons", "PrizePicks' easier and harder numbers, with how often each should hit."],
  ["/track", "Track record", "Every line the desk priced, graded after the game: do its chances come true, and what has it tested?"],
  ["/players", "Players", "Anyone with a line up: every prop, both sides, and two seasons of history."],
  ["/pairs", "Same-game pairs", "Picks from one game that tend to hit together, and the payout that makes them worth it."],
  ["/esports", "Esports", "How CS2, Valorant and other esports lines move. No sportsbook prices these."],
  ["/calc", "Calculators", "Odds, break-even and entry math, and how far a budget can swing."],
  ["/glossary", "What the words mean", "Every betting word the desk uses, in plain words."],
  ["/settings", "Settings", "Budget, limits, pricing options, credits and backups."],
];

export default function GuidePage() {
  return (
    <div className="max-w-[860px] space-y-4">
      <Headline title="How it works" className="pb-1">
        What the desk does, what its answers mean and how to use it. Two minutes.
      </Headline>

      <Part title="The idea">
        <p>
          PrizePicks pays a set amount, mostly the same whichever picks you choose. Sportsbooks don&apos;t: they charge by how likely each pick is, and
          they&apos;re very good at it. So the desk reads what the sportsbooks charge, works out how often each PrizePicks pick should hit, and checks whether
          that&apos;s often enough to make money.
        </p>
        <p>
          On a 2-pick entry, each pick has to hit about <B>{needInHundred(NEED)} times in 100</B>. A 3-pick pays better for its risk, so there it&apos;s about{" "}
          <B>{needInHundred(TRIO)}</B>. Most picks hit about 50.
        </p>
        <p>
          So the desk mostly puts three together: the third doubles what the entry pays, so it only has to hit more than half the time. All three hit about once
          in five tries, though, and a weak third isn&apos;t worth adding.
        </p>
        <div className="space-y-3 rounded-lg bg-[var(--panel-2)] px-4 py-3.5">
          {(
            [
              ["A usual pick", 0.5, TRIO, "skip"],
              ["A good one", 0.57, TRIO, "trio"],
              ["A great one", 0.61, NEED, "play"],
            ] as [string, number, number, Verdict][]
          ).map(([name, p, need, verdict]) => (
            <div key={name} className="grid items-center gap-x-4 gap-y-2 sm:grid-cols-[100px_minmax(0,1fr)_150px]">
              <div className="flex items-center justify-between text-[var(--fg)]">
                {name}
                <VerdictChip verdict={verdict} className="sm:hidden" />
              </div>
              <HitBar p={p} need={need} />
              <VerdictChip verdict={verdict} className="justify-self-start max-sm:hidden" />
            </div>
          ))}
        </div>
        <p>So most nights the answer is &quot;skip&quot;. Leaving those alone is what saves you money.</p>
      </Part>

      <Part title="Which PrizePicks boards it checks" id="boards">
        <p>
          All day it goes through the <B>NBA</B>, <B>NHL</B>, <B>NFL</B> and <B>college football</B> boards, normal and lowered numbers, and first-quarter points on
          the <B>NBA1Q</B> board. While there&apos;s a tour on it does tennis too. Whatever is best on any of them comes first.
        </p>
        <p>
          The other boards can&apos;t be judged, because there&apos;s nothing to judge them by. Sportsbooks sell only one side of most soccer picks. For the other quarters
          and halves one of them has both sides, or none. Few college basketball players have a price, and no esports player has. A pick there may be good, but the desk
          would be guessing.
        </p>
        <p>
          First-quarter points are newer and rest on two sportsbooks, FanDuel and BetRivers, where other picks take four. In a test on 122 games the ones they made
          look good hit 55 in 100, just what a 3-pick needs to break even: promising, not proven. PrizePicks&apos; <OutLink href="https://www.prizepicks.com/reboots">injury protection</OutLink> doesn&apos;t cover them: if the player
          leaves hurt after two minutes, the pick still counts.
        </p>
      </Part>

      <Part title="What the answers mean" className="only-simple">
        <ul className="space-y-3">
          {(Object.keys(VERDICT_MEANS) as (keyof typeof VERDICT_MEANS)[]).map((v) => (
            <li key={v} className="grid gap-x-4 gap-y-1 sm:grid-cols-[150px_minmax(0,1fr)]">
              <span>
                <VerdictChip verdict={v} />
              </span>
              <span>{VERDICT_MEANS[v]}</span>
            </li>
          ))}
        </ul>
      </Part>

      <Part title="What to do">
        <ol className="space-y-4">
          {STEPS.map(([title, body], i) => (
            <li key={title} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
              <span className="num flex h-7 w-7 items-center justify-center rounded-full bg-[var(--panel-3)] text-[14px] text-[var(--fg)]">{i + 1}</span>
              <div>
                <div className="font-medium text-[var(--fg)]">{title}</div>
                <div>{body}</div>
              </div>
            </li>
          ))}
        </ol>
      </Part>

      <Part title="Discounted numbers" id="discounts">
        <p>
          On Tuesdays (&quot;Taco Tuesday&quot;) and in Flash Sales, PrizePicks lowers a player&apos;s number for a few hours. At the usual payout that beats any
          normal pick. In 424 NBA games, numbers of 14.5 or more would have hit <B>71 times in 100</B> lowered by a fifth, and <B>76</B> lowered by a quarter. A
          2-pick needs {needInHundred(NEED)} from each.
        </p>
        <p>
          In the NBA, NFL, NHL and college football the desk finds them by itself: <To href="/">the first page</To> says what each is worth and what to put
          next to it. For any other, <To href="/players?discount=1">look the player up</To> and type in the number your app shows.
        </p>
        <p>
          Check what the entry pays before you play. PrizePicks says a discount pays the same, but its payout rules say it can change that. If your app shows
          something else, type that in too.
        </p>
        <p>
          Each discount goes in one entry, usually up to a small amount ($20 is PrizePicks&apos; example), and not with another promo. It can still miss: a 2-pick
          with one in it loses more often than it wins.
        </p>
      </Part>

      <Part title="Other apps" id="apps">
        <p>
          Underdog, Sleeper and Dabble have the same kind of picks, with their own numbers and payouts. The desk holds those against the sportsbooks too and lists the
          good ones under <To href="/apps">Other apps</To>. Two normal picks on Underdog pay 3.5 times your money, where PrizePicks pays 3, so each has to hit less
          often. On Sleeper every pick shows its own multiplier. Dabble pays like PrizePicks, but puts its own price on every pick: a likely one pays less.
        </p>
        <p>
          Don&apos;t expect many on Underdog and Sleeper. Their numbers follow the sportsbooks closely, and where one looks generous the app mostly pays less for it.
          Dabble&apos;s own prices are off more often, so it has more of them. That&apos;s new, and the desk keeps score of each app. Check that an app is open to you
          where you live, and <To href="/settings#apps">leave out</To> the ones you don&apos;t use.
        </p>
        <p>
          These apps move a good number within minutes too, so the desk looks at them again as you open a page or come back to it. When the app shows another number
          than the desk does, the good one is gone: skip it. Nothing can fill in your picks there, as the link for PrizePicks does. The button copies a player&apos;s name and
          opens the app, so you only paste it in the search, and then it has the next name.
        </p>
      </Part>

      <Part title="When to play a pick" id="when">
        <p>
          As soon as you see it. Open the app right away: if it shows the same number, that&apos;s the time, and if it shows another one, skip it. No hour is better than
          the others. Over 424 NBA games good numbers found in the morning were worth as much by the start as those found in the last half hour, but half of them were
          gone within 7 minutes.
        </p>
        <p>
          If you only want to sit down once, make it the last hour and a half before the games. That&apos;s when the most good numbers are up, and you know who&apos;s
          playing. Of those found four hours ahead or more, 1 in 12 looked like the wrong side by the start, and in 1 of 22 the player didn&apos;t play.
        </p>
        <p>
          The desk remembers what it showed you. It keeps a pick on its side while its price drifts, and when it finds the other side of something close to it, like
          Less on rebounds after More on rebounds and assists, it says so: played together, the two mostly cancel out.
        </p>
      </Part>

      <Part title="What usually costs people money">
        <dl className="space-y-3">
          {TRAPS.map(([what, why]) => (
            <div key={what}>
              <dt className="font-medium text-[var(--fg)]">{what}</dt>
              <dd>{why}</dd>
            </div>
          ))}
        </dl>
      </Part>

      <Part title="Picks from the same game" id="same-game">
        <p>
          Two picks from one game can rise and fall together, like a quarterback&apos;s passing yards and his receiver&apos;s receiving yards. When they help each
          other, both hit more often than you&apos;d expect. When they pull apart, less often. The desk works that out from past box scores and counts it on your slip.
        </p>
        <p>
          PrizePicks needs picks from at least two teams, and it can pay less than normal on some of these combinations, so check the payout the app shows.
        </p>
        <p className="only-analysis">
          For every pair of stats the desk has a league-wide figure, pooled over every pair of players (teammates, opponents, or one player&apos;s two stats), and
          blends it with the games the two players shared. Learned from last season and checked on this season&apos;s games, it predicts both-hit chances better than
          treating picks as unrelated: for one player&apos;s two stats it said <span className="num text-[var(--fg)]">31%</span> where{" "}
          <span className="num text-[var(--fg)]">32%</span> happened, and unrelated math said <span className="num">22%</span>. Teammate links are smaller, and
          opponents barely move together. See <To href="/pairs">Same-game pairs</To> for tonight&apos;s.
        </p>
      </Part>

      <Part title="How far to trust it">
        <p>
          A pick that hits 60 times in 100 still misses 40. Even a good 2-pick entry loses more nights than it wins: it comes out ahead because it pays 3 times your
          money when it hits. A 3-pick can miss ten times in a row with nothing wrong. So one night proves nothing. Judge it over months.
        </p>
        <p>
          You don&apos;t have to take the desk&apos;s word for it. <B>Is the desk any good?</B> in{" "}
          <Say simple={<To href="/ledger">Results</To>} analysis={<To href="/track">Track record</To>} /> says what its picks have proven so far and what they
          haven&apos;t, and the desk asks for a little more than break-even, because its chances can be off by a point.
        </p>
        <p>
          Prices can be a few minutes old, and injury news can break right up to the start, so check again just before you play. The desk knows NBA, NFL and NHL
          injuries. For other sports, look up the news yourself.
        </p>
        <p>
          PrizePicks changes its numbers too, and the good ones go first: half are gone within 10 minutes. So as you open a page the desk looks at the best picks&apos;
          games again, which takes a few seconds, and says what a number was changed to. A pick whose number it hasn&apos;t seen for 15 minutes is marked{" "}
          <B>Check the number</B>. It can still be a little behind: the number in the app is the one that counts.
        </p>
        <p>
          When PrizePicks changes a number, the sportsbooks have mostly moved theirs too: a star will only play part of the game, say. So a new number
          isn&apos;t called good by their older prices, however good it looks: it&apos;s marked <B>Can&apos;t tell</B> until the desk has newer ones. During the day
          that mostly takes a few minutes.
        </p>
        <p>
          The last games it shows for a player are counted from the real box scores, in the NBA, NFL and NHL. They often point the other way from the
          sportsbooks&apos; price. Go by the price: it knows those games too, and who&apos;s hurt, who&apos;s playing less and who they&apos;re up against.
        </p>
        <p className="only-simple">
          The check before games may use up to 3 of your 100 monthly PrizePicks credits a day, for picks and numbers it can&apos;t see for free. With a PropLine
          key it sees them all and needs none. Nothing else spends any unless you press a button that says so.{" "}
          <To href="/settings#evening">Change it in Settings</To>.
        </p>
        <p>
          This is research, not advice. If it stops being fun, take a break in <To href="/settings#limits">Settings</To>, or call or text <span className="whitespace-nowrap">1-800-GAMBLER</span> (free, 24/7).
        </p>
      </Part>

      <Part title="Want every number?" className="only-simple">
        <p>
          Tap <B>More</B>, then <B>Analysis</B>. It has the same picks with everything behind them, and tapping a word with a dotted line says what it
          means. <To href="/glossary">What the words mean</To> has them all in one place.
        </p>
      </Part>

      <Part title="Behind the numbers" className="only-analysis">
        <p>
          <B>Chance</B> is how often the books think a side hits, with their cut taken out. When they have another number (27.5 where PrizePicks has 25.5), their
          price is moved to PrizePicks&apos;. <B>Edge</B> is that chance minus what the payout needs: <span className="num">57.7%</span> on a 2-pick Power,{" "}
          <span className="num">54.2%</span> on a 5 or 6-pick Flex.
        </p>
        <p>
          A line that looks well above 50% is often just a price that&apos;s a little off, so edges use the <B>counted</B> chance: the books&apos; chance less the
          noise in it. Several books that agree barely lose anything, one book on its own loses about half a point, and a price moved from another number one to two. A
          line only the free cheat sheet prices keeps about a quarter of its lean, because its chances run high.
        </p>
        <p>
          Early prices are rougher, so hours before a game a lean from one book counts for about a third less, and one that several share for a few percent less.
          A pick takes <B>four books</B> to be called good (two in tennis and for first-quarter points): in 424 NBA games, the good-looking lines only one or two books priced hit 51 in 100.
          And an entry has to clear break-even by a point for each pick, since that&apos;s how far off the chances can be.
        </p>
        <p>
          Only prices from <B>after PrizePicks put its number up</B> say how good it is. Until that many books have one, the older prices count for half and the line
          can&apos;t be a good pick: in the same games, lines that looked good by prices from before a change hit 51 in 100, and 54 where the number hadn&apos;t
          changed. With PropLine both come in one read, minutes apart at most. Without it the desk reads that one game again, for one SportsGameOdds unit, up to 30
          times a day.
        </p>
        <p>
          A player can have several numbers for one stat: a goblin, the normal line and a demon. The easier number is never rated less likely than the harder one:
          when two prices disagree about that, the desk keeps the one with more behind it. Polymarket&apos;s player props don&apos;t count at all, because almost
          nobody trades them.
        </p>
        <p>
          Prices expire. One a book hasn&apos;t been seen offering for a third of the time left before the game (30 minutes at least, 3 hours at most) stops counting,
          and the line&apos;s details mark it too old. So with a PropLine key prices are read every 2 minutes from an hour and a half before a game and every few
          minutes earlier in the day, and without one right after PrizePicks&apos; board, about 50 minutes before the start.
        </p>
        <p>
          Overnight the desk reads how the games finished, scores every line it priced and adjusts how it prices. <To href="/track">Track record</To> shows what it
          has learned, whether its chances come true and every idea it has tested, the failed ones too. The <To href="/ledger">Ledger</To> tracks whether prices
          moved your way before the game, which shows a good eye long before profit does. <To href="/calc">Calculators</To> shows how far a budget can swing even
          when every chance is right.
        </p>
      </Part>

      <Part title="What costs credits" className="only-analysis">
        <p>
          Your picks don&apos;t: PropLine has PrizePicks&apos; whole board for free, and the desk reads it every few minutes. Credits are for the PrizePicks API, 100
          a month on its free plan, and one brings 100 lines at most, so they come last. Buttons that spend them say how many, like <B>Refresh page · 5 cr</B>, and the
          desk asks before it dips into the reserve you set. Everything else is free, including the cheat sheet, results, history and game lines. No button on the
          Simple pages spends any.
        </p>
        <p>
          One thing can spend by itself: <To href="/settings#evening">the check before games</To>, up to 3 credits a day, or fewer if you say so in Settings. While
          PropLine or its spare answers it needs none: they have PrizePicks&apos; whole board. Without them it comes through the free OddsPapi key, which leaves out
          whole numbers and a few stats. Then one credit is kept to read an entry&apos;s whole numbers again before it&apos;s shown, and costs nothing when PrizePicks has
          taken one down. The others each load 100 lines the board didn&apos;t have, of the stat where the sportsbooks&apos; prices have moved the most.
        </p>
        <p>
          Credits buy rows, not games. The Board already lists every game on PrizePicks&apos; whole board and the free cheat sheet. To see more of one when PropLine
          doesn&apos;t answer, pick it there and use <B>Load every standard line · 1 cr</B>: up to 100 standard lines starting at that game&apos;s time, so games that
          start together share a read. PrizePicks
          sends them in its own order, so one read can be nearly all one game&apos;s; <B>Next 100 · 1 cr</B> reads further.
        </p>
        <p>
          Four optional free keys add the sportsbooks. PropLine is the one to have: ten US books and exchanges, PrizePicks&apos; board with its discounts, Underdog,
          Sleeper and Dabble, all from the same minute, 1,000 reads a day. ParlayAPI is its spare: when PropLine hasn&apos;t answered for 5 minutes it has the same for
          an NBA, NFL or NHL game at a time, about 330 games a month. SportsGameOdds and OddsPapi (Pinnacle, the sharpest, and tennis) have monthly allowances too and
          do the rest. The desk paces all four.{" "}
          <B>+10 books</B> next to the prices shows when they were read, and <To href="/settings">Settings</To> what&apos;s left. Books copy each other, so ten that
          agree aren&apos;t ten opinions.
        </p>
      </Part>

      <Part title="Every page" className="only-analysis">
        <dl className="divide-y divide-[var(--grid)]">
          {PAGES.map(([href, name, what]) => (
            <div key={href} className="grid gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[170px_minmax(0,1fr)]">
              <dt>
                <To href={href}>{name}</To>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </Part>
    </div>
  );
}
