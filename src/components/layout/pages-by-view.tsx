"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { useView } from "@/lib/client/view";

/** A page with a Simple and an Analysis version: only the one showing is loaded. */
function byView(Simple: ComponentType, Analysis: ComponentType) {
  return function PageByView() {
    const { view, hydrated } = useView();
    if (!hydrated) return <PageSkeleton />;
    return view === "simple" ? <Simple /> : <Analysis />;
  };
}

const loading = () => <PageSkeleton />;

export const HomePage = byView(
  dynamic(() => import("@/components/simple/picks-view").then((m) => m.PicksView), { ssr: false, loading }),
  dynamic(() => import("@/components/board/board-view").then((m) => m.BoardView), { ssr: false, loading }),
);

export const GoodPicksPage = byView(
  dynamic(() => import("@/components/simple/good-view").then((m) => m.SimpleGood), { ssr: false, loading }),
  dynamic(() => import("@/components/good/good-view").then((m) => m.GoodView), { ssr: false, loading }),
);

export const AppsPage = byView(
  dynamic(() => import("@/components/simple/picks-view").then((m) => m.OtherPicks), { ssr: false, loading }),
  dynamic(() => import("@/components/apps/apps-view").then((m) => m.AppsView), { ssr: false, loading }),
);

export const SlipPage = byView(
  dynamic(() => import("@/components/simple/slip-view").then((m) => m.SimpleSlip), { ssr: false, loading }),
  dynamic(() => import("@/components/slip/slip-view").then((m) => m.SlipView), { ssr: false, loading }),
);

export const ResultsPage = byView(
  dynamic(() => import("@/components/simple/results-view").then((m) => m.SimpleResults), { ssr: false, loading }),
  dynamic(() => import("@/components/ledger/ledger-view").then((m) => m.LedgerView), { ssr: false, loading }),
);

export const PlayerPage = byView(
  dynamic(() => import("@/components/simple/lookup-view").then((m) => m.SimpleLookup), { ssr: false, loading }),
  dynamic(() => import("@/components/players/players-view").then((m) => m.PlayersView), { ssr: false, loading }),
);

export const SettingsByView = byView(
  dynamic(() => import("@/components/simple/settings-view").then((m) => m.SimpleSettings), { ssr: false, loading }),
  dynamic(() => import("@/components/settings/settings-view").then((m) => m.SettingsView), { ssr: false, loading }),
);

export const GamesPage = byView(
  dynamic(() => import("@/components/simple/games-view").then((m) => m.SimpleGames), { ssr: false, loading }),
  dynamic(() => import("@/components/games/games-view").then((m) => m.GamesView), { ssr: false, loading }),
);

export const AltsPage = byView(
  dynamic(() => import("@/components/simple/alts-view").then((m) => m.SimpleAlts), { ssr: false, loading }),
  dynamic(() => import("@/components/research/alts-view").then((m) => m.AltsView), { ssr: false, loading }),
);
