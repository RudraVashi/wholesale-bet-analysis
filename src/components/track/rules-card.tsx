"use client";

import { CheckCircle2, Hourglass, XCircle, type LucideIcon } from "lucide-react";
import { NightCheck } from "@/components/proof/night-check";
import { Fold } from "@/components/ui/fold";
import { Term } from "@/components/ui/term";
import { APPS } from "@/lib/apps";
import { useProof } from "@/lib/client/proof";
import { useScorebook } from "@/lib/client/scorebook";
import { monthDay, pct } from "@/lib/format";
import { BAR, IDEAS, LOCK, type IdeaScore, type IdeaVerdict } from "@/lib/ideas";
import { BANDS, type AnyApp, type Together } from "@/lib/scorebook";
import type { ScorebookStatus } from "@/lib/scorebook-status";

const day = (d: string) => monthDay(`${d}T18:00:00Z`);
const appName = (app: AnyApp) => (app === "prizepicks" ? "PrizePicks" : APPS[app].name);

/** How often lines hit next to the chance they were given. */
function Scored({ title, rows }: { title: string; rows: (Together & { label: string })[] }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="desk-table">
        <thead>
          <tr>
            <th>{title}</th>
            <th className="r">Lines</th>
            <th className="r">Said</th>
            <th className="r">Hit</th>
            <th className="r">
              <Term text="How far off luck alone could put it, two times in three. Lines of one game rise and fall together, so each game counts as one test.">Give or take</Term>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              <td className="r num">{r.n.toLocaleString()}</td>
              <td className="r num">{pct(r.said, 1)}</td>
              <td className="r num text-[var(--fg)]">{pct(r.hit, 1)}</td>
              <td className="r num text-[var(--fg-muted)]">{(r.se * 100).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STATE: Record<IdeaVerdict, { Icon: LucideIcon; color: string }> = {
  waiting: { Icon: Hourglass, color: "var(--fg-dim)" },
  passed: { Icon: CheckCircle2, color: "var(--good-text)" },
  failed: { Icon: XCircle, color: "var(--fg-dim)" },
};

/** Where an idea's test is, in a line. */
function progress(s: IdeaScore, kind: "fewer" | "more"): string {
  const by = s.gap == null ? "" : `${(Math.abs(s.gap) * 100).toFixed(1)} points`;
  const held = kind === "fewer" ? `its picks were worth ${by} ${(s.gap ?? 0) < 0 ? "less" : "more"} than the ones it leaves out` : `the ones it adds were ${by} ${(s.gap ?? 0) < 0 ? "short of" : "over"} what a pick needs`;
  const so = s.gap == null || s.se == null ? "" : ` By the start ${held}, give or take ${(s.se * 100).toFixed(1)}.`;
  if (s.verdict === "passed") return `Passed.${so}`;
  if (s.verdict === "failed") return `Didn't pass.${so}`;
  return s.nights === 0 ? "Waiting for its first night." : `${s.seen} of ${BAR.picks} picks so far.${so}`;
}

function Ideas({ scores }: { scores: IdeaScore[] }) {
  const of = new Map(scores.map((s) => [s.id, s]));
  return (
    <ul className="divide-y divide-[var(--grid)]">
      {IDEAS.map((idea) => {
        const s = of.get(idea.id);
        const { Icon, color } = STATE[s?.verdict ?? "waiting"];
        return (
          <li key={idea.id} className="flex gap-2.5 px-4 py-2.5 text-[13px] leading-relaxed">
            <Icon size={16} className="mt-0.5 shrink-0" style={{ color }} aria-hidden />
            <div className="min-w-0">
              <div className="text-[var(--fg)]">{idea.name}</div>
              <div className="text-[var(--fg-muted)]">{idea.why}</div>
              {s ? <div className="text-[12px] text-[var(--fg-dim)]">{progress(s, idea.kind)}</div> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Worth({ picks }: Pick<ScorebookStatus, "picks">) {
  if (!picks) return null;
  return (
    <p className="mt-2">
      The sportsbooks gave its picks <span className="num text-[var(--fg)]">{pct(picks.found, 1)}</span> when it found them, <span className="num text-[var(--fg)]">{pct(picks.later, 1)}</span> five minutes
      later and <span className="num text-[var(--fg)]">{pct(picks.close, 1)}</span> when the games started (<span className="num">{picks.n}</span> pick{picks.n === 1 ? "" : "s"}).
    </p>
  );
}

/** The locked rules, everything they judged, and the ideas that run next to them. */
export function RulesCard() {
  const status = useScorebook();
  const graded = useProof()?.status.record.picks.graded ?? null;
  if (!status) return null;
  const { apps, bands, ideas, last, nights, since } = status;
  const open = ideas.filter((i) => i.verdict === "waiting").length;
  const bandName = (from: number) => {
    const next = BANDS[BANDS.findIndex((b) => b === from) + 1];
    return next ? `${pct(from, 0)} to ${pct(next, 0)}` : `${pct(from, 0)} or more`;
  };
  return (
    <div className="overflow-hidden rounded-xl bg-[var(--panel)]">
      <div className="px-4 py-3">
        <h2 className="card-title">The rules are locked while they&apos;re tested</h2>
        <div className="mt-1 max-w-[90ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <p>
            How the desk picks hasn&apos;t changed since {day(LOCK.since)}, and won&apos;t until <span className="num">{LOCK.picks}</span> of its picks are scored
            {graded == null ? "" : <> (<span className="num text-[var(--fg)]">{graded}</span> so far)</>}. Rules that change every few days never get a record of their own. New ideas run next to them without
            touching a pick you see.
          </p>
          <Worth picks={status.picks} />
        </div>
      </div>
      <div className="border-t border-[var(--grid)]">
        <h3 className="px-4 pt-3 text-[14px] font-medium">Every line it judged, good or not</h3>
        {apps.length ? (
          <>
            <p className="max-w-[90ch] px-4 pb-2 text-[13px] leading-relaxed text-[var(--fg-muted)]">
              The likelier side of each line, by the sportsbooks&apos; prices when the desk first saw it, over {nights === 1 ? "one night" : <><span className="num">{nights}</span> nights</>} since {day(since!)}. The apps
              have mostly the same players, so four of them aren&apos;t four times the proof.
            </p>
            <Scored title="App" rows={apps.map((a) => ({ ...a, label: appName(a.app) }))} />
            <Fold label="PrizePicks by chance" className="border-t border-[var(--grid)] px-4">
              <div className="-mx-4">
                <Scored title="It said" rows={bands.map((b) => ({ ...b, label: bandName(b.from) }))} />
              </div>
            </Fold>
          </>
        ) : (
          <p className="px-4 pb-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">The desk scores each night the morning after, from the prices it saved. The first one shows up here then.</p>
        )}
      </div>
      <Fold label={`Ideas being tested: ${open}`} aside="none of them changes a pick yet" className="border-t border-[var(--grid)] px-4">
        <div className="-mx-4 border-t border-[var(--grid)]">
          <Ideas scores={ideas} />
        </div>
      </Fold>
      <NightCheck last={last} className="border-t border-[var(--grid)] px-4" />
    </div>
  );
}
