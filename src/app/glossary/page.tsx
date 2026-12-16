import { glossary, GLOSSARY_SECTIONS } from "@/lib/glossary";

export const metadata = { title: "What the words mean" };

export default function GlossaryPage() {
  return (
    <div className="mx-auto max-w-[860px] space-y-8">
      <div>
        <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">What the words mean</h1>
        <p className="mt-1 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
          On the Analysis pages, tap any word with a dotted line under it to see the same thing without leaving the page.
        </p>
      </div>
      {GLOSSARY_SECTIONS.map((s) => (
        <section key={s.title} className="space-y-3">
          <h2 className="text-[18px] font-semibold text-[var(--fg)]">{s.title}</h2>
          <dl className="divide-y divide-[var(--grid)] rounded-xl bg-[var(--panel)] px-4 sm:px-5">
            {s.ids.map((id) => {
              const { term, def, more } = glossary(id);
              return (
                <div key={id} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[200px_minmax(0,1fr)]">
                  <dt className="text-[16px] font-medium leading-snug text-[var(--fg)]">{term}</dt>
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
