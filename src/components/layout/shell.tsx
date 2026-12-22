"use client";

import {
  BookA,
  Calculator,
  ChevronDown,
  CircleCheck,
  Cloud,
  CloudOff,
  Compass,
  Ellipsis,
  Gamepad2,
  Ghost,
  LayoutList,
  Link2,
  ListChecks,
  NotebookText,
  RefreshCw,
  Settings,
  Smartphone,
  Swords,
  Target,
  Ticket,
  Trophy,
  UserSearch,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import { LimitBanner } from "@/components/layout/limit-banner";
import { ViewSwitch } from "@/components/layout/view-switch";
import { useSlip } from "@/lib/client/desk";
import { useDeviceSync, type SyncState } from "@/lib/client/sync";
import { useView } from "@/lib/client/view";
import { cn } from "@/lib/utils";
import type { View } from "@/lib/view";

interface NavItem {
  href: string;
  label: string;
  /** For the phone tab bar, where the label doesn't fit. */
  short?: string;
  Icon: LucideIcon;
}

interface Menu {
  /** Always in reach: the phone tab bar, and first on a wide screen. */
  main: NavItem[];
  /** Beside the main ones where there's room, under More on a phone. */
  wide: NavItem[];
  /** Under More everywhere. */
  more: NavItem[];
}

const GOOD: NavItem = { href: "/good-picks", label: "Good picks", Icon: CircleCheck };
const APPS: NavItem = { href: "/apps", label: "Other apps", Icon: Smartphone };
const PLAYERS: NavItem = { href: "/players", label: "Players", Icon: UserSearch };
const ALTS: NavItem = { href: "/alts", label: "Goblins & demons", Icon: Ghost };
const SETTINGS: NavItem = { href: "/settings", label: "Settings", Icon: Settings };

const MENUS: Record<View, Menu> = {
  simple: {
    main: [
      { href: "/", label: "Picks", Icon: ListChecks },
      GOOD,
      { href: "/slip", label: "My slip", Icon: Ticket },
      { href: "/games", label: "Games", Icon: Swords },
      { href: "/ledger", label: "Results", Icon: Trophy },
    ],
    wide: [{ ...PLAYERS, label: "Look up a player" }],
    more: [
      APPS,
      ALTS,
      { href: "/guide", label: "How it works", Icon: Compass },
      { href: "/glossary", label: "What the words mean", Icon: BookA },
      SETTINGS,
    ],
  },
  analysis: {
    main: [
      { href: "/", label: "Board", Icon: LayoutList },
      GOOD,
      { href: "/games", label: "Game lines", short: "Games", Icon: Swords },
      { href: "/slip", label: "Slip", Icon: Ticket },
      { href: "/ledger", label: "Ledger", Icon: NotebookText },
    ],
    wide: [ALTS, { href: "/track", label: "Track record", Icon: Target }, PLAYERS],
    more: [
      APPS,
      { href: "/pairs", label: "Same-game pairs", Icon: Link2 },
      { href: "/esports", label: "Esports", Icon: Gamepad2 },
      { href: "/calc", label: "Calculators", Icon: Calculator },
      { href: "/guide", label: "How it works", Icon: Compass },
      { href: "/glossary", label: "What the words mean", Icon: BookA },
      SETTINGS,
    ],
  },
};
const VIEWS: View[] = ["simple", "analysis"];

/** Pages only Analysis lists. Opened from Simple, they say they use betting terms. */
const ANALYSIS_ONLY = ["/track", "/pairs", "/esports", "/calc"];

const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

function SlipCount({ className }: { className?: string }) {
  const { legs, hydrated } = useSlip();
  if (!hydrated || legs.length === 0) return null;
  return (
    <span className={cn("rounded-full bg-[var(--accent-strong)] px-1.5 py-px text-[12px] font-medium leading-tight tabular-nums text-white", className)}>
      {legs.length}
      <span className="sr-only"> on your slip</span>
    </span>
  );
}

const SYNC: Record<Exclude<SyncState, "off">, { Icon: LucideIcon; word: string; title: string }> = {
  synced: { Icon: Cloud, word: "Synced", title: "Your slip, bets and settings match your other devices" },
  syncing: { Icon: RefreshCw, word: "Syncing", title: "Matching your slip, bets and settings with your other devices" },
  offline: { Icon: CloudOff, word: "Not syncing", title: "Couldn't reach the desk. Changes are kept on this device until it's back." },
};

function SyncMark({ state }: { state: SyncState }) {
  if (state === "off") return null;
  const { Icon, word, title } = SYNC[state];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-[var(--fg-dim)]" title={title}>
      <Icon size={15} className={state === "offline" ? "text-[var(--warn)]" : undefined} aria-hidden />
      <span className={state === "offline" ? "text-[var(--fg-muted)]" : "sr-only lg:not-sr-only"}>{word}</span>
    </span>
  );
}

/** The rest of the pages: a drop-down on a wide screen, a sheet above the tab bar on a phone. */
function MoreList({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return items.map(({ href, label, Icon }) => {
    const active = isActive(href, pathname);
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] md:min-h-10 md:text-[14px]",
          active ? "bg-[var(--panel-3)] text-[var(--fg)]" : "text-[var(--fg-muted)] hover:bg-[var(--panel-2)] hover:text-[var(--fg)]",
        )}
      >
        <Icon size={18} aria-hidden /> {label}
      </Link>
    );
  });
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { view, hydrated } = useView();
  const [moreAt, setMoreAt] = useState<string | null>(null);
  // The menu belongs to the page it was opened on; navigating closes it.
  const moreOpen = moreAt === pathname;
  // The unlock page stands alone: no menus, and nothing to sync until the device is let in.
  const bare = pathname === "/unlock";
  const sync = useDeviceSync(!bare);

  // The script in <head> set this before the first frame; from here on it follows the switch.
  useLayoutEffect(() => {
    if (hydrated) document.documentElement.setAttribute("data-view", view);
  }, [hydrated, view]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreAt(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  if (bare) return <main className="mx-auto max-w-[1400px] px-3 py-4 pt-[max(1rem,env(safe-area-inset-top))]">{children}</main>;

  const toggleMore = () => setMoreAt(moreOpen ? null : pathname);
  return (
    <div className="min-h-screen pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">
      {moreOpen ? <button className="fixed inset-0 z-40 cursor-default bg-black/50 md:bg-transparent" aria-label="Close menu" onClick={() => setMoreAt(null)} /> : null}

      <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-3 sm:px-4 lg:gap-6">
          <Link href="/" className="mono shrink-0 text-[14px] font-medium tracking-[0.18em] text-[var(--fg)]">
            EDGE DESK
          </Link>
          {VIEWS.map((v) => {
            const { main, wide, more } = MENUS[v];
            return (
              <nav key={v} className={cn("hidden min-w-0 items-center gap-0.5 md:flex", `only-${v}`)} aria-label="Main">
                {[...main, ...wide].map((item, i) => {
                  const active = isActive(item.href, pathname);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "h-9 items-center whitespace-nowrap rounded-lg px-2 text-[14px] transition-colors lg:px-2.5",
                        i < main.length ? "inline-flex" : "hidden min-[1180px]:inline-flex",
                        active ? "bg-[var(--panel-3)] text-[var(--fg)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]",
                      )}
                    >
                      {item.label}
                      {item.href === "/slip" ? <SlipCount className="ml-1.5" /> : null}
                    </Link>
                  );
                })}
                <div className="relative">
                  <button
                    type="button"
                    onClick={toggleMore}
                    aria-expanded={moreOpen}
                    className={cn(
                      "inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[14px] transition-colors hover:text-[var(--fg)] lg:px-2.5",
                      moreOpen || more.some((m) => isActive(m.href, pathname)) ? "text-[var(--fg)]" : "text-[var(--fg-muted)]",
                    )}
                  >
                    More <ChevronDown size={14} className={cn("transition-transform", moreOpen && "rotate-180")} aria-hidden />
                  </button>
                  {moreOpen ? (
                    <div className="absolute right-0 top-11 hidden w-60 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-2xl md:block">
                      <div className="min-[1180px]:hidden">
                        <MoreList items={wide} pathname={pathname} />
                      </div>
                      <MoreList items={more} pathname={pathname} />
                    </div>
                  ) : null}
                </div>
              </nav>
            );
          })}
          <div className="ml-auto flex items-center gap-3">
            <SyncMark state={sync.state} />
            <ViewSwitch />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-3 py-4 sm:px-4 sm:py-6">
        <LimitBanner />
        {ANALYSIS_ONLY.some((p) => isActive(p, pathname)) ? (
          <div className="only-simple mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[var(--panel)] px-4 py-3 text-[14px] text-[var(--fg-muted)]">
            This is an Analysis page, so it uses betting terms.
            <Link className="link" href="/glossary">
              What the words mean
            </Link>
            <Link className="link" href="/">
              Back to picks
            </Link>
          </div>
        ) : null}
        {children}
      </main>
      <footer className="page-foot mx-auto max-w-[1400px] px-4 pb-8 pt-2 text-[12px] leading-relaxed text-[var(--fg-dim)]">
        For research only: it places no bets, and it isn&apos;t betting or financial advice. Prices come from{" "}
        <a className="link" href="https://prizepicksapi.com/?ref=attribution" target="_blank" rel="noreferrer">
          Data by PrizePicks API
        </a>{" "}
        (independent, not affiliated with PrizePicks) and the sources in Settings, and can be 10 minutes old. Bet only what you can afford to lose. If it stops being
        fun, call or text <span className="whitespace-nowrap">1-800-GAMBLER</span>.
      </footer>

      {/* Phone: the main pages in a tab bar, the rest in a sheet above it. */}
      {VIEWS.map((v) => {
        const { main, wide, more } = MENUS[v];
        const rest = [...wide, ...more];
        return (
          <div key={v} className={cn("md:hidden", `only-${v}`)}>
            {moreOpen ? (
              <div className="fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-50 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-2xl">
                <MoreList items={rest} pathname={pathname} />
              </div>
            ) : null}
            <nav
              className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border)] bg-[var(--bg)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
              aria-label="Tabs"
            >
              {/* Widths follow the words, so six fit on the narrowest phone. */}
              <div className="flex px-1">
                {main.map(({ href, label, short, Icon }) => {
                  const active = isActive(href, pathname);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      className={cn("relative flex h-16 flex-auto flex-col items-center justify-center gap-1 whitespace-nowrap px-1 text-[12px]", active ? "text-[var(--fg)]" : "text-[var(--fg-dim)]")}
                    >
                      <Icon size={22} aria-hidden className={active ? "text-[var(--accent)]" : undefined} />
                      {short ?? label}
                      {href === "/slip" ? <SlipCount className="absolute right-[calc(50%-24px)] top-1.5" /> : null}
                    </Link>
                  );
                })}
                <button
                  type="button"
                  onClick={toggleMore}
                  aria-expanded={moreOpen}
                  className={cn(
                    "flex h-16 flex-auto flex-col items-center justify-center gap-1 px-1 text-[12px]",
                    moreOpen || rest.some((m) => isActive(m.href, pathname)) ? "text-[var(--fg)]" : "text-[var(--fg-dim)]",
                  )}
                >
                  <Ellipsis size={22} aria-hidden />
                  More
                </button>
              </div>
            </nav>
          </div>
        );
      })}
    </div>
  );
}
