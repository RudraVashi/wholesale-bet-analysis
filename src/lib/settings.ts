import { DEFAULT_FEES, type FeeSettings } from "@/lib/pricing/ev";
import type { AppId } from "@/lib/apps";
import type { BookId, DevigMethod } from "@/lib/types";

export interface DeskSettings {
  bankroll: number;
  /** Multiplier on full Kelly. 0.25 = quarter Kelly. */
  kellyMultiplier: number;
  /** Max stake on one straight bet, share of bankroll. */
  maxBetPct: number;
  /** Max stake on one pick'em entry, share of bankroll. */
  maxEntryPct: number;
  /** PrizePicks entry the board measures legs against, e.g. "flex-6". */
  entryKey: string;
  devigMethod: DevigMethod;
  bookWeights: Record<BookId, number>;
  includeStale: boolean;
  allowInterpolation: boolean;
  /** Edge (probability points) below which a leg is not flagged as a play. */
  minEdge: number;
  /** EV below which a straight bet is not flagged. */
  minEv: number;
  fees: FeeSettings;
  /** Credits to keep in reserve; refreshes that would dip below ask first. */
  creditReserve: number;
  /** Self-set limit on net losses over the last 7 days, in dollars. 0 = off. */
  weeklyLossLimit: number;
  /** Self-set limit on bets and entries logged per day. 0 = off. */
  dailyEntryLimit: number;
  /** A break the user chose to take, until this time (ISO). */
  breakUntil: string | null;
  /** The apps they use besides PrizePicks: what the desk looks for picks on, and sends alerts about. */
  apps: AppId[];
  /** The apps there were to choose from when these were saved. One the desk has learned since starts out on. */
  appsAsked: AppId[];
}

export const DEFAULT_SETTINGS: DeskSettings = {
  bankroll: 1000,
  kellyMultiplier: 0.25,
  maxBetPct: 0.02,
  maxEntryPct: 0.01,
  entryKey: "flex-6",
  devigMethod: "power",
  bookWeights: {
    novig: 3,
    fanduel: 2,
    kalshi: 1,
    polymarket: 1,
    betrivers: 0.75,
    // Extra books. Pinnacle is the sharpest; DraftKings sets its own player-prop prices;
    // the rest often follow the same feeds, so each counts for less.
    pinnacle: 3,
    draftkings: 2,
    caesars: 1,
    betmgm: 1,
    espnbet: 1,
    bovada: 0.75,
    fanatics: 1,
    hardrock: 1,
    prophetx: 1,
  },
  includeStale: false,
  allowInterpolation: true,
  minEdge: 0.01,
  minEv: 0.02,
  fees: DEFAULT_FEES,
  creditReserve: 10,
  weeklyLossLimit: 0,
  dailyEntryLimit: 0,
  breakUntil: null,
  apps: ["underdog", "sleeper", "dabble"],
  appsAsked: ["underdog", "sleeper", "dabble"],
};
/** The choice there was before `appsAsked` was saved along with it. */
const FIRST_ASKED: AppId[] = ["underdog", "sleeper"];

export function mergeSettings(saved: Partial<DeskSettings> | null | undefined): DeskSettings {
  if (!saved) return DEFAULT_SETTINGS;
  const { apps: chosen = DEFAULT_SETTINGS.apps, appsAsked: asked = FIRST_ASKED } = saved;
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    apps: DEFAULT_SETTINGS.apps.filter((app) => chosen.includes(app) || !asked.includes(app)),
    appsAsked: DEFAULT_SETTINGS.appsAsked,
    bookWeights: { ...DEFAULT_SETTINGS.bookWeights, ...(saved.bookWeights ?? {}) },
    fees: { ...DEFAULT_SETTINGS.fees, ...(saved.fees ?? {}) },
  };
}
