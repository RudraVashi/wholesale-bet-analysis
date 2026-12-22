"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { ProofFacts } from "@/components/proof/proof-card";
import { Fold } from "@/components/ui/fold";
import { Term } from "@/components/ui/term";
import { useProof } from "@/lib/client/proof";
import { barFor, skillOver } from "@/lib/evidence";
import { pct } from "@/lib/format";
import { TESTED } from "@/lib/tested";
import type { ScoreCard, TrackReport } from "@/lib/track";

const points = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}`;

/** The desk's error next to the closing price's and a coin's. */
function Scores({ s }: { s: ScoreCard }) {
  const rows: [string, ScoreCard["desk"]][] = [
    ["The desk", s.desk],
    ["Sportsbooks' closing price", s.close],
    ["Saying 50% every time", s.coin],
  ];
  const own = skillOver(s.desk.brier, s.coin.brier);
  const best = skillOver(s.close.brier, s.coin.brier);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Whose chances</th>
              <th className="r">
                <Term text="The average squared miss of a chance. 0 is perfect, and saying 50% every time scores 0.25. Lower is better.">Brier score</Term>
              </th>
              <th className="r">
                <Term text="Like the Brier score, but a confident mistake costs much more. Saying 50% every time scores 0.693. Lower is better.">Log loss</Term>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, v]) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="r num text-[var(--fg)]">{v.brier.toFixed(4)}</td>
                <td className="r num">{v.logLoss.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="max-w-[90ch] px-4 py-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        <span className="num">{s.n.toLocaleString()}</span> normal lines from <span className="num">{s.off.groups}</span> games. PrizePicks sets these near 50-50, so
        even the closing price only removes <span className="num text-[var(--fg)]">{pct(best, 1)}</span> of a coin&apos;s error; the desk, hours earlier, removes{" "}
        <span className="num text-[var(--fg)]">{pct(own, 1)}</span>. The side it leaned to hit <span className="num">{points(s.off.mean)}</span> points against what it said,{" "}
        {Math.abs(s.off.t) < 2 ? "which is within luck" : "which is more than luck"} (<span className="num">t {s.off.t.toFixed(1)}</span>, with each game&apos;s lines counted
        as one test).
      </p>
    </div>
  );
}

/** Groups further from what the desk said than luck explains, once how many were compared is counted. */
export function Standouts({ r }: { r: TrackReport }) {
  const all = [r.byLeague, r.bySource, r.bySide, r.byBooks, r.byPayout, r.byStat].flat();
  const bar = barFor(all.length);
  const out = all.filter((g) => g.t != null && Math.abs(g.t) >= bar && g.n >= 30);
  return (
    <p className="max-w-[90ch] px-4 pb-4 pt-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">
      With <span className="num">{all.length}</span> groups to compare, one or two look off by luck alone. It takes{" "}
      <span className="num">t {bar.toFixed(1)}</span> to mean something here.{" "}
      {out.length ? (
        <>
          Past it:{" "}
          {out.map((g, i) => (
            <span key={g.label}>
              {i > 0 ? ", " : ""}
              <span className="text-[var(--fg)]">{g.label}</span> (<span className="num">{points(g.actual - g.predicted)}</span> points)
            </span>
          ))}
          .
        </>
      ) : (
        "None of these is past it."
      )}
    </p>
  );
}

/** The evidence, strongest kind last: the check's picks, the scores of every chance, and what was tried on the way. */
export function EvidenceCard({ report }: { report: TrackReport | null }) {
  const got = useProof();
  const kept = TESTED.filter((t) => t.kept).length;
  if (!got && !report?.scores) return null;
  return (
    <div className="overflow-hidden rounded-xl bg-[var(--panel)]">
      <div className="px-4 py-3">
        <h2 className="text-[16px] font-semibold">Is the desk any good?</h2>
        {got ? (
          <div className="max-w-[90ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
            <p className="mt-1">
              <span className="font-medium text-[var(--fg)]">{got.proof.title}.</span> {got.proof.why}
            </p>
            <ProofFacts facts={got.proof.facts} />
            {got.proof.older ? <p className="mt-3">Before the rules changed: {got.proof.older}</p> : null}
          </div>
        ) : null}
      </div>
      {report?.scores ? (
        <div className="border-t border-[var(--grid)]">
          <h3 className="px-4 pt-3 text-[14px] font-medium">Every chance it gave, scored</h3>
          <Scores s={report.scores} />
        </div>
      ) : null}
      <Fold label={`Ideas tested so far: ${TESTED.length}, of which ${kept} were kept`} className="border-t border-[var(--grid)] px-4 pb-2">
        <ul className="-mx-4 divide-y divide-[var(--grid)] border-t border-[var(--grid)]">
          {TESTED.map((t) => (
            <li key={t.idea} className="flex gap-2.5 px-4 py-2.5 text-[13px] leading-relaxed">
              {t.kept ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--good-text)]" aria-hidden /> : <XCircle size={16} className="mt-0.5 shrink-0 text-[var(--fg-dim)]" aria-hidden />}
              <div className="min-w-0">
                <div className="text-[var(--fg)]">
                  {t.idea} <span className="text-[var(--fg-dim)]">{t.kept ? "· kept" : "· not used"}</span>
                </div>
                <div className="text-[var(--fg-muted)]">{t.found}</div>
                <div className="text-[12px] text-[var(--fg-dim)]">{t.on}</div>
              </div>
            </li>
          ))}
        </ul>
      </Fold>
    </div>
  );
}
