import { Headline } from "@/components/simple/parts";
import { glossary, GLOSSARY_SECTIONS } from "@/lib/glossary";

export const metadata = { title: "What the words mean" };

export default function GlossaryPage() {
  return (
    <div className="max-w-[920px] space-y-8">
      <Headline title="What the words mean">On the Analysis pages, tap any word with a dotted line under it to see the same thing without leaving the page.</Headline>
      {GLOSSARY_SECTIONS.map((s) => (
        <section key={s.title} className="space-y-3">
          <h2 className="heading">{s.title}</h2>
          <dl className="divide-y divide-[var(--grid)] rounded-xl bg-[var(--panel)] px-[18px] sm:px-5">
            {s.ids.map((id) => {
              const { term, def, more } = glossary(id);
              return (
                <div key={id} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[200px_minmax(0,1fr)]">
                  <dt className="text-[16px] font-bold leading-snug">{term}</dt>
                  <dd className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
                    {def}
                    {more ? <span className="mt-1.5 block text-[14px] text-[var(--fg-dim)]">{more}</span> : null}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
  );
}
