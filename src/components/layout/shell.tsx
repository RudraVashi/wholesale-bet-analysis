"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSlip } from "@/lib/client/desk";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Board" },
  { href: "/games", label: "Game lines" },
  { href: "/alts", label: "Goblins & demons" },
  { href: "/slip", label: "Slip" },
  { href: "/ledger", label: "Ledger" },
  { href: "/calc", label: "Calculators" },
  { href: "/glossary", label: "Glossary" },
  { href: "/settings", label: "Settings" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { legs, hydrated } = useSlip();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-2.5">
          <Link href="/" className="flex shrink-0 items-baseline gap-3">
            <span className="mono text-sm font-medium tracking-[0.2em] text-[var(--fg)]">EDGE DESK</span>
            <span className="hidden whitespace-nowrap text-[11px] text-[var(--fg-dim)] 2xl:inline">
              priced against the market, not the vibe
            </span>
          </Link>
          <nav className="-mx-1 flex min-w-0 items-center gap-0.5 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Main">
            {NAV.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "whitespace-nowrap rounded px-2.5 py-1.5 text-[13px] transition-colors",
                    active
                      ? "bg-[var(--panel-3)] text-[var(--fg)]"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]",
                  )}
                >
                  {item.label}
                  {item.href === "/slip" && hydrated && legs.length > 0 ? (
                    <span className="num ml-1.5 rounded bg-[var(--accent)] px-1.5 py-px text-[11px] text-white">
                      {legs.length}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-5">{children}</main>
      <footer className="mx-auto max-w-[1400px] px-4 pb-8 text-[11px] leading-relaxed text-[var(--fg-dim)]">
        Research tool for your own decisions — not betting or financial advice; it places nothing. Prices come from{" "}
        <a className="link" href="https://prizepicksapi.com/?ref=attribution" target="_blank" rel="noreferrer">
          Data by PrizePicks API
        </a>{" "}
        (independent, not affiliated with PrizePicks). Free-plan book prices run 5–10 minutes behind. Bet only what you
        can afford to lose.
      </footer>
    </div>
  );
}
