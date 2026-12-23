"use client";

import { ExternalLink, Smartphone } from "lucide-react";
import Link from "next/link";
import { unseen } from "@/components/simple/app-picks";
import { Panel } from "@/components/simple/parts";
import { Card } from "@/components/ui/card";
import { PageHead } from "@/components/ui/page-head";
import { appNeeds, APPS, appsRecord, appsTitle, checkedWords, entryWords, openLink, worthOf, type AppId, type AppNow, type AppPick } from "@/lib/apps";
import { useApps } from "@/lib/client/apps";
import { useDeskLines } from "@/lib/client/desk-lines";
import { pct, pts, startTime, timeOfDay, unbroken } from "@/lib/format";
import { matchup } from "@/lib/pick";
import { times } from "@/lib/plain";

type Desk = ReturnType<typeof useDeskLines>;

const hasPicks = (a: AppNow) => a.entry != null || a.good.length > 0;
/** The nearest at any of them, for when none is good enough. */
const nearest = (apps: AppNow[]) =>
  apps
    .flatMap((a) => a.near)
    .sort((a, b) => worthOf(b) - worthOf(a))
    .slice(0, 3);

/** Opens an app where its picks are. Nothing for one without an address that does. */
function OpenApp({ app, league, className, size }: { app: AppId; league: string; className: string; size: number }) {
  const link = openLink(app, league);
  return link ? (
    <a href={link} target="_blank" rel="noreferrer" className={className}>
      <ExternalLink size={size} aria-hidden /> Open {APPS[app].name}
    </a>
  ) : null;
}

/** Analysis: what's worth playing on the other apps you use, with every number. Simple has them on the Picks page. */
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
        Each app&apos;s own numbers against the sportsbooks&apos; prices, at what it pays. Underdog pays 3.5× for two and 6.5× for three, and Dabble 3× and 6×, times the picks&apos; own
        multipliers (Dabble&apos;s worked out from its prices). Sleeper pays the multipliers alone. Four or more books behind each, games in the next 36 hours, one pick a player.{" "}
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
                <h2 className="card-title">{APPS[a.app].name}</h2>
                <OpenApp app={a.app} league={(a.entry?.picks[0] ?? a.good[0]!).league} className="link inline-flex items-center gap-1.5 text-[13px]" size={13} />
              </div>
              <div className="overflow-x-auto">
                <Table picks={[...(a.entry?.picks ?? []), ...a.good]} together={a.entry?.picks.length ?? 0} minEv={minEv} />
              </div>
              {a.entry ? <p className="max-w-[90ch] border-t border-[var(--grid)] px-4 py-3 text-[14px] leading-relaxed text-[var(--fg-muted)]">{entryWords(a.entry, minEv).join(" ")}</p> : null}
            </Card>
          ))}
          {near.length ? (
            <Card>
              <h2 className="border-b border-[var(--grid)] px-4 py-3 card-title">Closest to good enough</h2>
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
          const need = appNeeds(p, minEv, i < together ? together : undefined);
          return (
            <tr key={p.key} className="border-t border-[var(--grid)]">
              <td className="px-4 py-2.5">
                <span className="font-medium text-[var(--fg)]">{p.player}</span>{" "}
                <span className="num text-[var(--fg-muted)]">
                  {APPS[p.app].press[p.side]} {p.line} {p.stat}
                </span>
                {i < together ? <span className="ml-2 text-[12px] text-[var(--accent)]">In the {together}-pick</span> : null}
                {named ? <span className="ml-2 text-[12px] text-[var(--fg-dim)]">{APPS[p.app].name}</span> : null}
              </td>
              <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                {p.league} · {matchup(p)} · {unbroken(startTime(p.startsAt))}
              </td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg)]">{pct(p.chance)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg-muted)]">{pct(need)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg)]">{pts(p.chance - need)}</td>
              <td className="num px-3 py-2.5 text-right text-[var(--fg-muted)]">{times(p.times)}</td>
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
        <Link href={`/?app=${found[0].app}`} className="link whitespace-nowrap">
          See them
        </Link>
      </p>
    </Panel>
  );
}
