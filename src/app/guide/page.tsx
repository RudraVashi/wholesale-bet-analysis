import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

const STEPS: { title: string; body: React.ReactNode }[] = [
  {
    title: "Set your bankroll and limits",
    body: (
      <>
        In{" "}
        <Link className="link" href="/settings">
          Settings
        </Link>
        , enter the money you&apos;ve set aside for this (and only this), plus a weekly loss limit. Stakes are sized from the bankroll, and the
        desk warns you when you get near a limit.
      </>
    ),
  },
  {
    title: "Check the Board",
    body: (
      <>
        The{" "}
        <Link className="link" href="/">
          Board
        </Link>{" "}
        opens with Pick of the Day: the line the sportsbooks like most today, compared with what PrizePicks pays. Below it, every line for a
        sport with its chance and edge. Green means the books think that side hits more often than the payout needs.
      </>
    ),
  },
  {
    title: "Look anyone up",
    body: (
      <>
        <Link className="link" href="/players">
          Players
        </Link>{" "}
        finds any player with a line up and shows all their props, both sides priced, plus two seasons of history against the line and
        tonight&apos;s matchup.
      </>
    ),
  },
  {
    title: "Build a slip",
    body: (
      <>
        Add 2 to 6 legs, then open the{" "}
        <Link className="link" href="/slip">
          Slip
        </Link>
        . It tells you which entry type (Power or Flex) pays best for those legs, your chance to profit, and a sensible stake. Legs from the
        same game move together, so the slip flags them.
      </>
    ),
  },
  {
    title: "Enter it on PrizePicks yourself, then log it",
    body: (
      <>
        This desk places nothing. Make the entry in the PrizePicks app, then press <span className="text-[var(--fg)]">Log entry to ledger</span>{" "}
        so your record and limits stay accurate.
      </>
    ),
  },
  {
    title: "Let it grade itself",
    body: (
      <>
        After the games, the Slip and the{" "}
        <Link className="link" href="/ledger">
          Ledger
        </Link>{" "}
        fill in each leg from ESPN box scores (NBA, NFL and NHL) and work out what the entry paid. It&apos;s free.
      </>
    ),
  },
];

const PAGES: [string, string, string][] = [
  ["/", "Board", "Today's lines for one sport, priced by the books. Pick of the Day, the AI analyst and the best 2-pick live here."],
  ["/games", "Game lines", "Spreads, totals and moneylines from Kalshi, and a combo builder."],
  ["/alts", "Goblins & demons", "PrizePicks' easier and harder alternate lines, with history and what the books imply."],
  ["/slip", "Slip", "Price an entry before you play it, and see how it did after."],
  ["/pairs", "Same-game pairs", "Picks from one game that tend to hit together, and the payout that makes them worth it."],
  ["/ledger", "Ledger", "Every bet you log: profit, expected profit, and whether you beat the closing price."],
  ["/track", "Track record", "Every line the cheat sheet priced, graded after the game: do the market's chances come true?"],
  ["/players", "Players", "Search anyone with a line up."],
  ["/esports", "Esports", "How CS2, Valorant and other esports lines move after PrizePicks posts them. No book prices these."],
  ["/calc", "Calculators", "Odds, break-even and parlay math."],
  ["/glossary", "Glossary", "Every term the desk uses, in plain words."],
  ["/settings", "Settings", "Bankroll, limits, pricing options, credits and backups."],
];

export default function GuidePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[20px] font-semibold">Start here</h1>
        <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--fg-muted)]">
          A two-minute tour. The short version: sportsbooks are very good at pricing player props. PrizePicks pays a fixed amount no matter how
          likely a pick is. When the books say a pick hits more often than PrizePicks&apos; payout needs, that pick is worth a look.
        </p>
      </div>

      <Card>
        <CardHeader className="text-[13px] font-medium">The one number to know</CardHeader>
        <CardBody className="space-y-2 text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <p>
            Every line shows a <span className="text-[var(--fg)]">chance</span>: how often the books think that side hits, with their margin taken
            out. A standard PrizePicks pick needs to hit about <span className="num text-[var(--fg)]">57.7%</span> of the time to break even on a
            2-pick Power play, and about <span className="num text-[var(--fg)]">54.2%</span> on a 5- or 6-pick Flex.
          </p>
          <p>
            <span className="text-[var(--fg)]">Edge</span> is the chance minus what&apos;s needed. A pick at 59.7% on a 2-pick Power has a +2 point
            edge. That&apos;s a good one; most lines sit near 50% and have none.
          </p>
          <p>
            Because most lines sit near 50%, a line that looks well above it is often a price that&apos;s a little off, especially when one or
            two books set it. So the desk shows a second number, the <span className="text-[var(--fg)]">counted</span> chance: the books&apos;
            chance less the noise in their prices. Six books that agree barely move it (about half a point); one book on its own loses two or
            so. Edges, Pick of the Day and Best entry all use the counted chance, and a line&apos;s details show both, plus how far apart the
            books are. Prices also expire: one a book hasn&apos;t been seen offering for a while (a third of the time left before the game,
            between 30 minutes and 3 hours) stops counting, and the line&apos;s details mark it too old.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="text-[13px] font-medium">A good routine</CardHeader>
        <CardBody>
          <ol className="space-y-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[28px_1fr] gap-2 text-[13px] leading-relaxed">
                <span className="num flex h-6 w-6 items-center justify-center rounded-full bg-[var(--panel-3)] text-[12px] text-[var(--fg)]">{i + 1}</span>
                <span>
                  <span className="font-medium text-[var(--fg)]">{s.title}.</span> <span className="text-[var(--fg-muted)]">{s.body}</span>
                </span>
              </li>
            ))}
          </ol>
        </CardBody>
      </Card>

      <Card id="same-game" className="scroll-mt-16">
        <CardHeader className="text-[13px] font-medium">Picks from the same game</CardHeader>
        <CardBody className="space-y-2 text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <p>
            Picks in one game can move together. A quarterback&apos;s passing yards and his receiver&apos;s receiving yards rise and fall together,
            and a player&apos;s points and his points + rebounds + assists almost always do. PrizePicks pays a fixed table as if every pick were
            unrelated, so picks that hit together are worth more than their chances multiplied, and picks that pull apart are worth less.
          </p>
          <p>
            The desk measures this from ESPN box scores. For every pair of stats it has a league-wide figure, pooled over every pair of players
            (teammates, opponents, or one player&apos;s two stats), and it blends that with the games the two players actually shared. Learned
            from last season and checked against this season&apos;s games, it predicts both-hit chances better than treating picks as unrelated.
            For one player&apos;s two stats it predicted both hitting <span className="num text-[var(--fg)]">31%</span> of the time where{" "}
            <span className="num text-[var(--fg)]">32%</span> happened (unrelated math said <span className="num">22%</span>). Teammate links
            are smaller (an NFL quarterback with a receiver, NHL linemates), and opponents barely move together at all.
          </p>
          <p>
            You&apos;ll see it on the{" "}
            <Link className="link" href="/slip">
              Slip
            </Link>{" "}
            (EV, stake and payout check), in Best entry when you allow more than one pick per game, and on{" "}
            <Link className="link" href="/pairs">
              Same-game pairs
            </Link>
            . Two catches: PrizePicks needs picks from at least two teams, and it can pay less than its standard table on some same-game
            combinations. So compare the app&apos;s payout with the desk&apos;s <span className="text-[var(--fg)]">worth it at</span> figure.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="text-[13px] font-medium">What costs credits</CardHeader>
        <CardBody className="space-y-2 text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <p>
            Fresh PrizePicks lines come from the PrizePicks API, which allows 100 credits a month on the free plan. Buttons that spend them say so,
            like <span className="num text-[var(--fg)]">Paid page · 5 cr</span>, and the desk asks before dipping into the reserve you set. Everything
            marked <span className="text-[var(--fg)]">free</span> (the cheat sheet, history, results, game lines) costs nothing.
          </p>
          <p>
            Credits buy rows, not games. The Board already lists every game on the free cheat sheet, with its top props, before you spend
            anything. The paid page is 100 rows the API picks, for 5 credits, and they tend to come one game at a time, mostly goblins and demons.
            To see more of a game you care about, pick it on the Board and use{" "}
            <span className="num text-[var(--fg)]">Load every standard line · 1 cr</span>: it reads up to 100 standard lines starting at that
            game&apos;s time (games that start together share one read), and the extra books below price them at the exact number.
            PrizePicks sends those lines in its own order, not game by game, so one read can be nearly all one game&apos;s; each game&apos;s
            header says how many it got, and <span className="num text-[var(--fg)]">Next 100 · 1 cr</span> reads further.
          </p>
          <p>Book prices on the free plan run 5 to 10 minutes behind, and every price shows how old it is.</p>
          <p>
            Two optional free keys add more books to the same lines: six US sportsbooks and Pinnacle, the sharpest. They have their own monthly
            allowances, which the desk paces for you; the <span className="text-[var(--fg)]">+7 books</span> marker next to the prices shows when they
            were read, and{" "}
            <Link className="link" href="/settings">
              Settings
            </Link>{" "}
            shows what&apos;s left. More books agreeing makes a chance more trustworthy, but books copy each other, so seven aren&apos;t seven opinions.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="text-[13px] font-medium">Honest expectations</CardHeader>
        <CardBody className="space-y-2 text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <p>
            A real edge is small. Even good picks lose often, and a 6-leg entry usually misses. Judge yourself over hundreds of picks, not one
            night: the ledger tracks <span className="text-[var(--fg)]">closing-line value</span> (whether the price moved your way before the game),
            which shows skill long before profit does.
          </p>
          <p>
            This is a research tool, not advice. Bet only money you can afford to lose. If it stops being fun, take a break from{" "}
            <Link className="link" href="/settings#limits">
              Settings
            </Link>{" "}
            or call or text 1-800-GAMBLER (free, 24/7).
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="text-[13px] font-medium">Every page</CardHeader>
        <CardBody className="p-0">
          <dl className="divide-y divide-[var(--grid)]">
            {PAGES.map(([href, name, what]) => (
              <div key={href} className="grid gap-1 px-4 py-2.5 text-[13px] sm:grid-cols-[160px_1fr]">
                <dt>
                  <Link className="link font-medium" href={href}>
                    {name}
                  </Link>
                </dt>
                <dd className="text-[var(--fg-muted)]">{what}</dd>
              </div>
            ))}
          </dl>
        </CardBody>
      </Card>
    </div>
  );
}
