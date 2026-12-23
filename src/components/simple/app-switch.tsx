"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { HeadSlot } from "@/components/layout/head-slot";
import type { AppId } from "@/lib/apps";
import { appName, type PlayApp } from "@/lib/plays";
import { cn } from "@/lib/utils";

/** Where each app's picks are. */
export const appHref = (app: PlayApp) => (app === "prizepicks" ? "/" : `/?app=${app}`);

/** PrizePicks and the other apps you use. `live`: the ones with something to play. Nothing when PrizePicks is the only one. */
export function AppSwitch({ chosen, app, live }: { chosen: AppId[]; app: PlayApp; live: ReadonlySet<PlayApp> }) {
  if (chosen.length === 0) return null;
  return (
    <HeadSlot>
      <nav aria-label="Your apps" className="flex gap-0.5 rounded-xl bg-[var(--panel)] p-1 lg:gap-1">
        {(["prizepicks", ...chosen] satisfies PlayApp[]).map((a) => {
          const on = a === app;
          return (
            <Link
              key={a}
              href={appHref(a)}
              replace
              scroll={false}
              aria-current={on ? "page" : undefined}
              className={cn(
                "relative flex min-h-11 flex-auto items-center justify-center gap-2 rounded-[14px] px-2 text-[15px] lg:min-h-10 lg:flex-none lg:px-4",
                on ? "bg-[var(--chosen)] font-bold text-[var(--fg-strong)]" : "font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)]",
              )}
            >
              {appName(a)}
              {live.has(a) ? (
                <>
                  {/* Four apps fill a phone's width, so there it sits over the name. */}
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)] lg:static" aria-hidden />
                  <span className="sr-only">has something to play</span>
                </>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </HeadSlot>
  );
}

/** On a page with nothing to play: the app that has something. */
export function Elsewhere({ live, app }: { live: ReadonlySet<PlayApp>; app: PlayApp }) {
  const [there] = [...live].filter((a) => a !== app);
  return there ? (
    <Link href={appHref(there)} replace className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-[var(--tint)] px-[18px] py-3 text-[16px] font-bold leading-snug text-[var(--tint-fg)] hover:brightness-110">
      {appName(there)} has something to play
      <ChevronRight size={20} className="shrink-0" aria-hidden />
    </Link>
  ) : null;
}
