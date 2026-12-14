"use client";

import { BookA, Calculator, Compass, Ellipsis, Gamepad2, Ghost, LayoutList, Link2, NotebookText, Settings, Swords, Target, Ticket, UserSearch, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LimitBanner } from "@/components/layout/limit-banner";
import { useSlip } from "@/lib/client/desk";
import { useDeviceSync } from "@/lib/client/sync";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  short: string;
  Icon: LucideIcon;
}

const NAV: NavItem[] = [
  { href: "/", label: "Board", short: "Board", Icon: LayoutList },
  { href: "/games", label: "Game lines", short: "Games", Icon: Swords },
  { href: "/alts", label: "Goblins & demons", short: "Goblins", Icon: Ghost },
  { href: "/slip", label: "Slip", short: "Slip", Icon: Ticket },
  { href: "/ledger", label: "Ledger", short: "Ledger", Icon: NotebookText },
  { href: "/track", label: "Track record", short: "Track", Icon: Target },
  { href: "/pairs", label: "Same-game pairs", short: "Pairs", Icon: Link2 },
  { href: "/players", label: "Players", short: "Players", Icon: UserSearch },
  { href: "/esports", label: "Esports", short: "Esports", Icon: Gamepad2 },
  { href: "/calc", label: "Calculators", short: "Calculators", Icon: Calculator },
  { href: "/guide", label: "Guide", short: "Guide", Icon: Compass },
  { href: "/glossary", label: "Glossary", short: "Glossary", Icon: BookA },
  { href: "/settings", label: "Settings", short: "Settings", Icon: Settings },
];
/** On a phone the first five sit in the tab bar; the rest go under More. */
const TABS = NAV.slice(0, 5);
const MORE = NAV.slice(5);

const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

function SlipCount({ className }: { className?: string }) {
  const { legs, hydrated } = useSlip();
  if (!hydrated || legs.length === 0) return null;
  return <span className={cn("num rounded bg-[var(--accent)] px-1.5 py-px text-[11px] leading-tight text-white", className)}>{legs.length}</span>;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [moreAt, setMoreAt] = useState<string | null>(null);
  // The menu belongs to the page it was opened on; navigating closes it.
  const moreOpen = moreAt === pathname;
  // The unlock page stands alone: no menus, and nothing to sync until the device is let in.
  const bare = pathname === "/unlock";
  const sync = useDeviceSync(!bare);

  if (bare) return <main className="mx-auto max-w-[1400px] px-3 py-4 pt-[max(1rem,env(safe-area-inset-top))]">{children}</main>;

  return (
    <div className="min-h-screen pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-2.5">
          <Link href="/" className="flex shrink-0 items-baseline gap-3">
            <span className="mono text-sm font-medium tracking-[0.2em] text-[var(--fg)]">EDGE DESK</span>
            <span className="hidden whitespace-nowrap text-[11px] text-[var(--fg-dim)] 2xl:inline">priced against the market, not the vibe</span>
          </Link>
          <nav className="-mx-1 hidden min-w-0 items-center gap-0.5 overflow-x-auto px-1 [scrollbar-width:none] md:flex [&::-webkit-scrollbar]:hidden" aria-label="Main">
            {NAV.map((item) => {
              const active = isActive(item.href, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "whitespace-nowrap rounded px-2.5 py-1.5 text-[13px] transition-colors",
                    active ? "bg-[var(--panel-3)] text-[var(--fg)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]",
                  )}
                >
                  {item.label}
                  {item.href === "/slip" ? <SlipCount className="ml-1.5" /> : null}
                </Link>
              );
            })}
          </nav>
          {sync.state !== "off" ? (
            <span
              className="shrink-0 text-[11px] text-[var(--fg-dim)] md:hidden"
              title={sync.state === "synced" ? "Your slip, bets and settings match your other devices" : "Couldn't reach the desk to sync; changes are kept on this device"}
            >
              {sync.state === "synced" ? "Synced" : sync.state === "syncing" ? "Syncing…" : "Offline"}
            </span>
          ) : null}
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-3 py-4 sm:px-4 sm:py-5">
        <LimitBanner />
        {children}
      </main>
      <footer className="mx-auto max-w-[1400px] px-4 pb-8 text-[11px] leading-relaxed text-[var(--fg-dim)]">
        Research tool for your own decisions — not betting or financial advice; it places nothing. Prices come from{" "}
        <a className="link" href="https://prizepicksapi.com/?ref=attribution" target="_blank" rel="noreferrer">
          Data by PrizePicks API
        </a>{" "}
        (independent, not affiliated with PrizePicks). Free-plan book prices run 5–10 minutes behind. Bet only what you
        can afford to lose.
      </footer>

      {/* Phone tab bar */}
      {moreOpen ? <button className="fixed inset-0 z-40 bg-black/40 md:hidden" aria-label="Close menu" onClick={() => setMoreAt(null)} /> : null}
      {moreOpen ? (
        <div className="fixed inset-x-3 bottom-[calc(68px+env(safe-area-inset-bottom))] z-50 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1 shadow-xl md:hidden">
          {MORE.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href, pathname) ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded px-3 py-3 text-[14px]",
                isActive(href, pathname) ? "bg-[var(--panel-3)] text-[var(--fg)]" : "text-[var(--fg-muted)]",
              )}
            >
              <Icon size={18} aria-hidden /> {label}
            </Link>
          ))}
        </div>
      ) : null}
      <nav
        className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border)] bg-[var(--bg)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        aria-label="Tabs"
      >
        <div className="grid grid-cols-6">
          {TABS.map(({ href, short, Icon }) => {
            const active = isActive(href, pathname);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[10.5px]", active ? "text-[var(--fg)]" : "text-[var(--fg-dim)]")}
              >
                <Icon size={20} aria-hidden className={active ? "text-[var(--accent)]" : undefined} />
                {short}
                {href === "/slip" ? <SlipCount className="absolute right-[calc(50%-22px)] top-2" /> : null}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreAt(moreOpen ? null : pathname)}
            aria-expanded={moreOpen}
            className={cn(
              "flex h-16 flex-col items-center justify-center gap-1 text-[10.5px]",
              moreOpen || MORE.some((m) => isActive(m.href, pathname)) ? "text-[var(--fg)]" : "text-[var(--fg-dim)]",
            )}
          >
            <Ellipsis size={20} aria-hidden />
            More
          </button>
        </div>
      </nav>
    </div>
  );
}
