"use client";

import { CircleCheck, Clock3, ExternalLink, Smartphone } from "lucide-react";
import Link from "next/link";
import { AlertsLink, Checking, Heading, Panel } from "@/components/simple/parts";
import { PickWords } from "@/components/simple/pick-row";
import { ChanceMeter } from "@/components/simple/verdict";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { PageHead } from "@/components/ui/page-head";
import { appNeeds, APPS, appsRecord, appsTitle, checkedWords, entryWords, NORMAL_UNDERDOG, openLink, type AppId, type AppNow, type AppPick } from "@/lib/apps";
import { useApps } from "@/lib/client/apps";
import { useDeskLines } from "@/lib/client/desk-lines";
import { pct, pts, startTime, timeOfDay, unbroken } from "@/lib/format";
import { matchup } from "@/lib/pick";
import { gameWords, needInHundred, times } from "@/lib/plain";

type Desk = ReturnType<typeof useDeskLines>;

const hasPicks = (a: AppNow) => a.entry != null || a.good.length > 0;
/** When an app's lines are from. */
const seenAt = (a: AppNow) => (a.at ? `${a.lines.toLocaleString("en-US")} lines checked, from ${timeOfDay(a.at)}` : null);
/** The nearest at any of them, for when none is good enough. */
const nearest = (apps: AppNow[]) =>
  apps
    .flatMap((a) => a.near)
    .sort((a, b) => b.chance * b.share - a.chance * a.share)
    .slice(0, 3);

/** Simple: what to play on the other apps you use, in words. */
export function SimpleApps() {
  const desk = useDeskLines();
  const apps = useApps(desk);
  if (!desk.ready) return <Checking className="mx-auto max-w-[1120px]" />;
  const found = apps.filter(hasPicks);
  const near = found.length ? [] : nearest(apps);
  const { minEv } = desk.settings;
  const normal = needInHundred(appNeeds(NORMAL_UNDERDOG, minEv));
  const Icon = found.length ? CircleCheck : Clock3;
  return (
    <div className="mx-auto grid max-w-[1120px] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Panel aria-labelledby="other-apps" className="px-4 py-5 sm:px-6">
          <div className="flex items-start gap-3.5">
            <Icon size={28} strokeWidth={2} className="mt-0.5 shrink-0" style={{ color: found.length ? "var(--good)" : "var(--fg-muted)" }} aria-hidden />
            <div className="min-w-0">
              <h1 id="other-apps" className="text-balance text-[24px] font-semibold leading-tight text-[var(--fg)]">
                {appsTitle(apps)}
              </h1>
              <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
                {found.length ? "Enter these in that app yourself. Its numbers change too, so check them there first." : <Nothing desk={desk} apps={apps} />}
              </p>
            </div>
          </div>
          {near.length ? (
            <div className="mt-5">
              <h2 className="text-[14px] font-medium text-[var(--fg)]">Closest to good enough</h2>
              <ul className="mt-2 border-y border-[var(--grid)] [&>li]:px-0">
                {near.map((p) => (
                  <Row key={p.key} p={p} minEv={minEv} named />
                ))}
              </ul>
            </div>
          ) : null}
        </Panel>

        {found.map((a) => (
          <section key={a.app} aria-label={APPS[a.app].name} className="space-y-3">
            <Heading note={seenAt(a)}>{APPS[a.app].name}</Heading>
            <HowToEnter app={a.app} league={(a.entry?.picks[0] ?? a.good[0]!).league} />
            {a.entry ? (
              <Panel className="overflow-hidden">
                <h3 className="px-4 pb-1 pt-4 text-[16px] font-semibold text-[var(--fg)]">Play these two together</h3>
                <ul>
                  {a.entry.picks.map((p) => (
                    <Row key={p.key} p={p} minEv={minEv} copy />
                  ))}
                </ul>
                <div className="space-y-1.5 border-t border-[var(--grid)] px-4 py-3.5 text-[15px] leading-relaxed">
                  {entryWords(a.entry, minEv).map((line, i) => (
                    <p key={line} className={i ? "max-w-[62ch] font-medium text-[var(--fg)]" : "max-w-[62ch] text-[var(--fg-muted)]"}>
                      {line}
                    </p>
                  ))}
                </div>
              </Panel>
            ) : null}
            {a.good.length ? (
              <Panel className="overflow-hidden">
                <h3 className="px-4 pb-1 pt-4 text-[16px] font-semibold text-[var(--fg)]">{a.entry ? "Also good" : a.good.length > 1 ? "Good, but all from one game" : "Good, but nothing to put with it yet"}</h3>
                <ul>
                  {a.good.map((p) => (
                    <Row key={p.key} p={p} minEv={minEv} copy />
                  ))}
                </ul>
              </Panel>
            ) : null}
          </section>
        ))}
      </div>

      <aside className="space-y-4" aria-label="More help">
        <Panel className="px-4 py-3.5">
          <h2 className="text-[15px] font-medium text-[var(--fg)]">Why look at other apps?</h2>
          <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">
            Each app sets its own numbers and pays its own way. On Underdog 2 picks pay 3.5 times your money, where PrizePicks pays 3, so a normal pick there has to hit
            about {normal} times in 100, {needInHundred(desk.bars.need) - normal} fewer than in a PrizePicks 2-pick. On Sleeper every pick shows its own multiplier. The
            desk holds them all against the same sportsbook prices.
          </p>
          <p className="mt-2 text-[14px] leading-relaxed text-[var(--fg-muted)]">
            Only play on an app that&apos;s open to you where you live.{" "}
            <Link href="/settings#apps" className="link">
              Choose your apps
            </Link>
          </p>
        </Panel>
        <Record desk={desk} apps={apps} />
      </aside>
    </div>
  );
}

function Nothing({ desk, apps }: { desk: Desk; apps: AppNow[] }) {
  if (apps.length === 0)
    return (
      <>
        You haven&apos;t picked any apps besides PrizePicks.{" "}
        <Link href="/settings#apps" className="link">
          Choose your apps
        </Link>
      </>
    );
  const looked = checkedWords(apps);
  if (!looked) return <>{unseen(desk)}</>;
  return (
    <>
      The desk checked {looked}. They match what the sportsbooks say, or don&apos;t pay enough to make up for it. That changes most in the last hour and a half before games.{" "}
      <AlertsLink pregame={desk.cheat.data?.pregame} />
    </>
  );
}

/** Why there are no numbers to go by. */
function unseen(desk: Desk): string {
  const source = desk.cheat.data?.books?.sources.find((s) => s.source === "propline");
  return source && !source.configured
    ? "Their numbers come with a free PropLine key, and this desk doesn't have one yet."
    : "It hasn't read their numbers in the last half hour. It reads them again when there are games in the next 12 hours.";
}

/** How the picks there have done so far, once any were scored. */
function Record({ desk, apps }: { desk: Desk; apps: AppNow[] }) {
  const said = appsRecord(desk.cheat.data?.pregame?.apps, apps.map((a) => a.app));
  return said ? (
    <Panel className="px-4 py-3.5">
      <h2 className="text-[15px] font-medium text-[var(--fg)]">How these have done</h2>
      <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">{said}</p>
    </Panel>
  ) : null;
}

/** Opens an app where its picks are. Nothing for one without an address that does. */
function OpenApp({ app, league, className, size }: { app: AppId; league: string; className: string; size: number }) {
  const link = openLink(app, league);
  return link ? (
    <a href={link} target="_blank" rel="noreferrer" className={className}>
      <ExternalLink size={size} aria-hidden /> Open {APPS[app].name}
    </a>
  ) : null;
}

/** Getting the picks into the app: it can be opened from here, but they have to be looked up there. */
function HowToEnter({ app, league }: { app: AppId; league: string }) {
  const { name } = APPS[app];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <p className="max-w-[62ch] flex-1 basis-[260px] text-[14px] leading-relaxed text-[var(--fg-muted)]">
        {name} has no link that fills picks in for you, the way PrizePicks does. Copy a name below, {openLink(app, league) ? "open the app" : `open ${name}`} and paste it in the search there.
      </p>
      <OpenApp app={app} league={league} className={buttonVariants({ variant: "secondary", className: "h-10" })} size={16} />
    </div>
  );
}

function Row({ p, minEv, named, copy }: { p: AppPick; minEv: number; /** Say which app it's at. */ named?: boolean; /** With a button that copies the name. */ copy?: boolean }) {
  /** The multiplier next to it in the app: every pick at Sleeper has one, some at Underdog. */
  const shows = p.app === "sleeper" ? p.share : p.times;
  return (
    <li className="grid items-center gap-x-5 gap-y-1.5 border-t border-[var(--grid)] px-4 py-3.5 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_minmax(150px,230px)]">
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[16px] font-medium leading-snug text-[var(--fg)]">{p.player}</div>
            <PickWords pick={p} press={APPS[p.app].press[p.side]} className="block text-[15px] leading-snug text-[var(--fg-muted)]" />
          </div>
          {copy ? <CopyButton text={p.player} label="Copy name" what={`Copy ${p.player}`} className="shrink-0 px-3 text-[14px]" /> : null}
        </div>
        <div className="mt-0.5 text-[13px] leading-snug text-[var(--fg-dim)]">
          {named ? `${APPS[p.app].name}${shows ? ` at ${times(shows)}` : ""}. ` : ""}
          {unbroken(gameWords(p))}
          {!named && shows ? `. ${APPS[p.app].name} shows ${times(shows)} on it` : ""}
        </div>
      </div>
      <ChanceMeter p={p.chance} need={appNeeds(p, minEv)} />
    </li>
  );
}

/** Analysis: the same with every number. */
export function AppsView() {
  const desk = useDeskLines();
  const apps = useApps(desk);
  const { minEv } = desk.settings;
  const found = apps.filter(hasPicks);
  const near = nearest(apps);
  const looked = checkedWords(apps);
  const said = appsRecord(desk.cheat.data?.pregame?.apps, apps.map((a) => a.app));
  return (
    <div className="space-y-5">
      <PageHead title={desk.ready ? appsTitle(apps) : "Checking the other apps…"}>
        Each app&apos;s own numbers against the sportsbooks&apos; prices, at what it pays. A 2-pick Standard entry at Underdog pays 3.5× times both picks&apos; multipliers; at Sleeper it pays
        their two payouts multiplied together. Four or more books behind each, games in the next 36 hours, one pick a player.{" "}
        <Link href="/settings#apps" className="link">
          Choose your apps
        </Link>
      </PageHead>
      {desk.ready ? (
        <>
          {apps.length ? <p className="max-w-[80ch] text-[14px] text-[var(--fg-muted)]">{looked ? `Checked ${looked}.` : unseen(desk)}</p> : null}
          {found.map((a) => (
            <Card key={a.app}>
              <div className="flex items-center justify-between gap-3 border-b border-[var(--grid)] px-4 py-3">
                <h2 className="text-[16px] font-semibold text-[var(--fg)]">{APPS[a.app].name}</h2>
                <OpenApp app={a.app} league={(a.entry?.picks[0] ?? a.good[0]!).league} className="link inline-flex items-center gap-1.5 text-[13px]" size={13} />
              </div>
              <div className="overflow-x-auto">
                <Table picks={[...(a.entry?.picks ?? []), ...a.good]} together={a.entry ? 2 : 0} minEv={minEv} />
              </div>
              {a.entry ? <p className="max-w-[90ch] border-t border-[var(--grid)] px-4 py-3 text-[14px] leading-relaxed text-[var(--fg-muted)]">{entryWords(a.entry, minEv).join(" ")}</p> : null}
            </Card>
          ))}
          {near.length ? (
            <Card>
              <h2 className="border-b border-[var(--grid)] px-4 py-3 text-[16px] font-semibold text-[var(--fg)]">Closest to good enough</h2>
              <div className="overflow-x-auto">
                <Table picks={near} together={0} minEv={minEv} named />
              </div>
            </Card>
          ) : null}
        </>
      ) : (
        <div className="h-2.5 w-full max-w-[640px] animate-pulse rounded-full bg-[var(--panel-3)]" role="status" aria-label="Loading" />
      )}
      {said ? <p className="max-w-[80ch] text-[13px] text-[var(--fg-dim)]">{said}</p> : null}
    </div>
  );
}

const HEADS = ["Pick", "Game", "Chance", "Needs", "Over", "Pays", "Books", "Seen"];

function Table({ picks, together, minEv, named }: { picks: AppPick[]; together: number; minEv: number; named?: boolean }) {
  return (
    <table className="w-full min-w-[720px] text-[13px]">
      <thead>
        <tr className="text-left text-[12px] text-[var(--fg-dim)]">
          {HEADS.map((h, i) => (
            <th key={h} className={i > 1 ? "px-3 py-2 text-right font-medium" : "px-4 py-2 font-medium"}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {picks.map((p, i) => {
          const need = appNeeds(p, minEv);
          return (
            <tr key={p.key} className="border-t border-[var(--grid)]">
              <td className="px-4 py-2.5">
                <span className="font-medium text-[var(--fg)]">{p.player}</span>{" "}
                <span className="num text-[var(--fg-muted)]">
                  {APPS[p.app].press[p.side]} {p.line} {p.stat}
                </span>
                {i < together ? <span className="ml-2 text-[12px] text-[var(--accent)]">In the 2-pick</span> : null}
                {named ? <span className="ml-2 text-[12px] text-[var(--fg-dim)]">{APPS[p.app].name}</span> : null}
              </td>
              <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                {p.league} · {matchup(p)} · {unbroken(startTime(p.startsAt))}
              </td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg)]">{pct(p.chance)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg-muted)]">{pct(need)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg)]">{pts(p.chance - need)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg-muted)]">{times(p.app === "underdog" ? (p.times ?? 1) : p.share)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg-muted)]">{p.books}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg-dim)]">{timeOfDay(p.seenAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** On the pages about PrizePicks: another app you use has an entry worth playing. Nothing when none has. */
export function OtherAppsNote({ desk }: { desk: Desk }) {
  const found = useApps(desk).filter((a) => a.entry);
  if (!desk.ready || found.length === 0) return null;
  return (
    <Panel className="flex items-start gap-3 px-4 py-3.5" aria-label="Other apps">
      <Smartphone size={18} className="mt-0.5 shrink-0 text-[var(--good)]" aria-hidden />
      <p className="text-[15px] leading-relaxed text-[var(--fg-muted)]">
        <span className="font-medium text-[var(--fg)]">{appsTitle(found)}.</span>{" "}
        <Link href="/apps" className="link whitespace-nowrap">
          See them
        </Link>
      </p>
    </Panel>
  );
}
