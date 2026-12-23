"use client";

import {
  BookA,
  Calculator,
  ChartNoAxesColumn,
  ChevronDown,
  CircleCheck,
  Cloud,
  CloudOff,
  Compass,
  Gamepad2,
  Ghost,
  LayoutList,
  Link2,
  ListChecks,
  Menu as MenuIcon,
  RefreshCw,
  Settings,
  Smartphone,
  Swords,
  Target,
  Ticket,
  UserSearch,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import { HEAD_SLOT } from "@/components/layout/head-slot";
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
  Icon: LucideIcon;
}

interface Menu {
  /** Always in reach: the phone's tab bar, and first on a wide screen. */
  main: NavItem[];
  /** Beside those on a screen with the room, under More on one without. */
  wide: NavItem[];
  /** Under More everywhere. */
  more: NavItem[];
}

const GOOD: NavItem = { href: "/good-picks", label: "Good picks", Icon: CircleCheck };
const PLAYERS: NavItem = { href: "/players", label: "Players", Icon: UserSearch };
const ALTS: NavItem = { href: "/alts", label: "Goblins & demons", Icon: Ghost };
const HELP: NavItem[] = [
  { href: "/guide", label: "How it works", Icon: Compass },
  { href: "/glossary", label: "What the words mean", Icon: BookA },
];
const SETTINGS: NavItem = { href: "/settings", label: "Settings", Icon: Settings };

const MENUS: Record<View, Menu> = {
  simple: {
    main: [
      { href: "/", label: "Picks", Icon: ListChecks },
      { href: "/slip", label: "My slip", Icon: Ticket },
      { href: "/ledger", label: "Results", Icon: ChartNoAxesColumn },
    ],
    wide: [{ ...PLAYERS, label: "Look up a player" }],
    more: [GOOD, { href: "/games", label: "Who's likely to win", Icon: Swords }, ALTS, ...HELP, SETTINGS],
  },
  analysis: {
    main: [
      { href: "/", label: "Board", Icon: LayoutList },
      { href: "/slip", label: "Slip", Icon: Ticket },
      { href: "/ledger", label: "Ledger", Icon: ChartNoAxesColumn },
    ],
    wide: [GOOD, { href: "/games", label: "Game lines", Icon: Swords }, ALTS, { href: "/track", label: "Track record", Icon: Target }, PLAYERS],
    more: [
      { href: "/apps", label: "Other apps", Icon: Smartphone },
      { href: "/pairs", label: "Same-game pairs", Icon: Link2 },
      { href: "/esports", label: "Esports", Icon: Gamepad2 },
      { href: "/calc", label: "Calculators", Icon: Calculator },
      ...HELP,
      SETTINGS,
    ],
  },
};
const VIEWS: View[] = ["simple", "analysis"];
/** Where a view has the room for `wide`: beside the main pages, and gone from More. Whole class names, or Tailwind doesn't find them. */
const ROOM: Record<View, { beside: string; under: string }> = {
  simple: { beside: "md:inline-flex", under: "md:hidden" },
  analysis: { beside: "min-[1180px]:inline-flex", under: "min-[1180px]:hidden" },
};

/** Pages only Analysis lists. Opened from Simple, they say they use betting terms. */
const ANALYSIS_ONLY = ["/track", "/pairs", "/esports", "/calc"];

const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

/** How many picks are on the slip: a mark on the phone's tab, a number in brackets in the wide menu. */
function SlipCount({ badge }: { badge?: boolean }) {
  const { legs, hydrated } = useSlip();
  if (!hydrated || legs.length === 0) return null;
  return badge ? (
    <span className="absolute left-[calc(50%+6px)] top-1.5 min-w-[18px] rounded-full bg-[var(--accent-strong)] px-1 text-center text-[12px] font-bold leading-[18px] text-[var(--accent-fg)]">
      {legs.length}
      <span className="sr-only"> on your slip</span>
    </span>
  ) : (
    <>&nbsp;({legs.length})</>
  );
}

const SYNC: Record<Exclude<SyncState, "off">, { Icon: LucideIcon; word: string; title: string }> = {
  synced: { Icon: Cloud, word: "Saved on your PC", title: "Your slip, bets and settings are kept on the PC, the same for every device that opens this address" },
  syncing: { Icon: RefreshCw, word: "Saving on your PC", title: "Matching your slip, bets and settings with what's kept on the PC" },
  offline: { Icon: CloudOff, word: "Not saved on your PC yet", title: "Couldn't reach the desk. Changes are kept on this device until it's back." },
};

function SyncMark({ state, className }: { state: SyncState; className?: string }) {
  if (state === "off") return null;
  const { Icon, word, title } = SYNC[state];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-2 text-[13px] text-[var(--fg-muted)]", className)} title={title}>
      <Icon size={15} className={state === "offline" ? "text-[var(--warn)]" : undefined} aria-hidden />
      {word}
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
          "flex min-h-12 items-center gap-3.5 rounded-lg px-3 text-[17px] font-semibold md:min-h-11 md:text-[16px]",
          active ? "bg-[var(--chosen)] text-[var(--fg-strong)]" : "text-[var(--fg)] hover:bg-[var(--panel-3)]",
        )}
      >
        <Icon size={20} className={active ? undefined : "text-[var(--fg-muted)]"} aria-hidden /> {label}
      </Link>
    );
  });
}

/** Under the pages in More: which view this is, and whether what's here is saved. */
function MoreFoot({ state, onView }: { state: SyncState; onView: () => void }) {
  return (
    <div className="mt-2 space-y-2.5 border-t border-[var(--border)] px-3 pb-2 pt-3">
      <ViewSwitch className="w-full" onChange={onView} />
      <SyncMark state={state} />
    </div>
  );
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

  if (bare) return <main className="page py-4 pt-[max(1rem,env(safe-area-inset-top))]">{children}</main>;

  const toggleMore = () => setMoreAt(moreOpen ? null : pathname);
  const closeMore = () => setMoreAt(null);
  return (
    <div className="min-h-screen pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">
      {moreOpen ? <button className="fixed inset-0 z-40 cursor-default bg-black/50 md:bg-transparent" aria-label="Close menu" onClick={closeMore} /> : null}

      {/* A phone has no header, only a cover behind the clock and the battery so the page doesn't slide under them. */}
      <div className="fixed inset-x-0 top-0 z-50 h-[env(safe-area-inset-top)] bg-[var(--bg)] md:hidden" aria-hidden />
      <header className="sticky top-0 z-50 hidden bg-[var(--bar)] pt-[env(safe-area-inset-top)] md:block">
        <div className="page flex min-h-16 items-center gap-6">
          {VIEWS.map((v) => {
            const { main, wide, more } = MENUS[v];
            const link = cn("min-h-11 items-center whitespace-nowrap transition-colors", v === "simple" ? "text-[17px]" : "text-[15px]");
            return (
              <nav key={v} className={cn("flex min-w-0 items-center", v === "simple" ? "gap-6" : "gap-5", `only-${v}`)} aria-label="Main">
                {[...main, ...wide].map((item, i) => {
                  const active = isActive(item.href, pathname);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        link,
                        i < main.length ? "inline-flex" : `hidden ${ROOM[v].beside}`,
                        active ? "font-bold text-[var(--fg-strong)]" : "font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)]",
                      )}
                    >
                      {item.label}
                      {item.href === "/slip" ? <SlipCount /> : null}
                    </Link>
                  );
                })}
                <div className="relative">
                  <button
                    type="button"
                    onClick={toggleMore}
                    aria-expanded={moreOpen}
                    className={cn(
                      link,
                      "inline-flex gap-1 hover:text-[var(--fg)]",
                      moreOpen || more.some((m) => isActive(m.href, pathname)) ? "font-bold text-[var(--fg-strong)]" : "font-semibold text-[var(--fg-muted)]",
                    )}
                  >
                    More <ChevronDown size={16} className={cn("transition-transform", moreOpen && "rotate-180")} aria-hidden />
                  </button>
                  {moreOpen ? (
                    <div className="absolute left-0 top-12 hidden max-h-[calc(100dvh-80px)] w-72 overflow-y-auto rounded-xl bg-[var(--panel)] p-2 shadow-2xl ring-1 ring-[var(--border)] md:block">
                      <div className={ROOM[v].under}>
                        <MoreList items={wide} pathname={pathname} />
                      </div>
                      <MoreList items={more} pathname={pathname} />
                      <MoreFoot state={sync.state} onView={closeMore} />
                    </div>
                  ) : null}
                </div>
              </nav>
            );
          })}
          <div className="ml-auto flex items-center gap-4">
            {sync.state === "offline" ? <SyncMark state={sync.state} /> : null}
            {/* Filled by the page: see head-slot. */}
            <div id={HEAD_SLOT} />
            <ViewSwitch className="only-analysis" />
          </div>
        </div>
      </header>

      <main className="page pb-6 pt-[max(18px,calc(env(safe-area-inset-top)+10px))] md:pt-8">
        {sync.state === "offline" ? (
          <p role="status" className="mb-4 flex items-start gap-2.5 rounded-lg bg-[var(--bar)] px-4 py-3 text-[14px] leading-snug text-[var(--fg-muted)] md:hidden">
            <CloudOff size={16} className="mt-px shrink-0 text-[var(--warn)]" aria-hidden /> Can&apos;t reach the desk. What you change stays on this phone until it&apos;s back.
          </p>
        ) : null}
        <LimitBanner />
        {ANALYSIS_ONLY.some((p) => isActive(p, pathname)) ? (
          <div className="only-simple mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[var(--bar)] px-4 py-3 text-[14px] text-[var(--fg-muted)]">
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
      <footer className="page pb-8 pt-2 text-[12px] leading-relaxed text-[var(--fg-dim)]">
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
        const tab = (active: boolean) =>
          cn("relative flex h-16 flex-1 flex-col items-center justify-center gap-[3px] text-[13px]", active ? "font-bold text-[var(--fg-strong)]" : "font-semibold text-[var(--fg-muted)]");
        return (
          <div key={v} className={cn("md:hidden", `only-${v}`)}>
            {moreOpen ? (
              <div className="fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-50 max-h-[calc(100dvh-96px-env(safe-area-inset-bottom)-env(safe-area-inset-top))] overflow-y-auto rounded-xl bg-[var(--panel)] p-2 shadow-2xl ring-1 ring-[var(--border)]">
                <MoreList items={rest} pathname={pathname} />
                <MoreFoot state={sync.state} onView={closeMore} />
              </div>
            ) : null}
            <nav className="fixed inset-x-0 bottom-0 z-50 bg-[var(--bar)] pb-[env(safe-area-inset-bottom)]" aria-label="Pages">
              <div className="flex px-2">
                {main.map(({ href, label, Icon }) => {
                  const active = isActive(href, pathname);
                  return (
                    <Link key={href} href={href} aria-current={active ? "page" : undefined} className={tab(active)}>
                      <Icon size={24} strokeWidth={2.2} aria-hidden />
                      {label}
                      {href === "/slip" ? <SlipCount badge /> : null}
                    </Link>
                  );
                })}
                <button type="button" onClick={toggleMore} aria-expanded={moreOpen} className={tab(moreOpen || rest.some((m) => isActive(m.href, pathname)))}>
                  <MenuIcon size={24} strokeWidth={2.2} aria-hidden />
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
