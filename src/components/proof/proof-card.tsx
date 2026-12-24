"use client";

import { CircleCheck, CircleHelp, CircleX, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { NightCheck } from "@/components/proof/night-check";
import { useProof } from "@/lib/client/proof";
import { useScorebook } from "@/lib/client/scorebook";
import type { Proof, ProofLevel } from "@/lib/proof";
import { everyLine } from "@/lib/scorebook-status";

const LOOK: Record<ProofLevel, { Icon: LucideIcon; color: string }> = {
  none: { Icon: CircleHelp, color: "var(--fg-muted)" },
  early: { Icon: CircleHelp, color: "var(--fg-muted)" },
  against: { Icon: CircleX, color: "var(--neg)" },
  signs: { Icon: CircleCheck, color: "var(--good)" },
  strong: { Icon: CircleCheck, color: "var(--good)" },
};

/** The question, the answer and what it rests on. */
export function ProofFacts({ facts }: Pick<Proof, "facts">) {
  if (facts.length === 0) return null;
  return (
    <dl className="mt-3 space-y-2.5 border-t border-[var(--grid)] pt-3 text-[14px] leading-relaxed">
      {facts.map((f) => (
        <div key={f.label}>
          <dt className="text-[13px] text-[var(--fg-dim)]">{f.label}</dt>
          <dd className="text-[var(--fg-muted)]">{f.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Is the desk any good? In plain words, with what it's based on. Nothing until the record is in. */
export function ProofCard() {
  const id = useId();
  const got = useProof();
  const scored = useScorebook();
  if (!got) return null;
  const { proof } = got;
  const every = scored && everyLine(scored);
  const { Icon, color } = LOOK[proof.level];
  return (
    <section aria-labelledby={id} className="rounded-xl bg-[var(--panel)] px-4 py-4">
      <h2 id={id} className="card-title">
        Is the desk any good?
      </h2>
      <div className="mt-2 flex items-start gap-2.5">
        <Icon size={20} className="mt-0.5 shrink-0" style={{ color }} aria-hidden />
        <div className="min-w-0">
          <p className="text-[15px] font-medium leading-snug text-[var(--fg)]">{proof.title}</p>
          <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">{proof.why}</p>
        </div>
      </div>
      <ProofFacts facts={every ? [...proof.facts, { label: "Every line", text: every }] : proof.facts} />
      {proof.older ? (
        <p className="mt-3 border-t border-[var(--grid)] pt-3 text-[14px] leading-relaxed text-[var(--fg-muted)]">
          <span className="text-[13px] text-[var(--fg-dim)]">Before the change</span>
          <br />
          {proof.older}
        </p>
      ) : null}
      {scored ? <NightCheck last={scored.last} className="mt-3 border-t border-[var(--grid)] pt-1" /> : null}
    </section>
  );
}
