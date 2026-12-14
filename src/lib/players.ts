import type { AltLine } from "@/lib/alt-lines";
import type { EsportsLine } from "@/lib/esports";
import { normName, type PickCandidate } from "@/lib/pick";

/**
 * Every player the desk can see, across sports and sources: priced PrizePicks
 * lines (saved boards and the free cheat sheet), goblins and demons, and the
 * esports tracker. Built in the browser from data already loaded; free.
 */

export interface PlayerProp {
  stat: string;
  line: number;
  over: PickCandidate | null;
  under: PickCandidate | null;
  startsAt: string | null;
}

export interface PlayerEntry {
  /** `${league}|${normalized name}`, stable across refreshes. */
  id: string;
  league: string;
  name: string;
  team: string | null;
  opponent: string | null;
  /** The soonest game among the player's lines. */
  startsAt: string | null;
  props: PlayerProp[];
  alts: AltLine[];
  esports: EsportsLine[];
}

export const playerId = (league: string, name: string) => `${league}|${normName(name)}`;

const t = (iso: string | null) => {
  const v = Date.parse(iso ?? "");
  return Number.isFinite(v) ? v : Number.POSITIVE_INFINITY;
};
const sooner = (a: string | null, b: string | null) => (t(b) < t(a) ? b : a);

export function buildPlayerIndex(candidates: PickCandidate[], alts: AltLine[], esports: EsportsLine[]): PlayerEntry[] {
  const out = new Map<string, PlayerEntry>();
  const entry = (league: string, name: string, team: string | null, opponent: string | null, startsAt: string | null) => {
    const id = playerId(league, name);
    let e = out.get(id);
    if (!e) {
      e = { id, league, name, team, opponent, startsAt, props: [], alts: [], esports: [] };
      out.set(id, e);
    } else {
      e.team ??= team;
      e.opponent ??= opponent;
      e.startsAt = sooner(e.startsAt, startsAt);
    }
    return e;
  };

  const props = new Map<string, Map<string, PlayerProp>>();
  for (const c of candidates) {
    const e = entry(c.league, c.player, c.team, c.opponent, c.startsAt);
    let byProp = props.get(e.id);
    if (!byProp) props.set(e.id, (byProp = new Map()));
    const k = `${normName(c.stat)}|${c.line}`;
    let p = byProp.get(k);
    if (!p) byProp.set(k, (p = { stat: c.stat, line: c.line, over: null, under: null, startsAt: c.startsAt }));
    if (c.side === "over") p.over = c;
    else p.under = c;
  }
  for (const [id, byProp] of props) {
    out.get(id)!.props = [...byProp.values()].sort((a, b) => a.stat.localeCompare(b.stat) || a.line - b.line);
  }

  for (const a of alts) entry(a.league, a.player, a.team, a.opponent, a.startsAt).alts.push(a);
  for (const x of esports) {
    if (x.gone) continue;
    entry(x.league, x.player, x.team, x.opponent, x.startsAt).esports.push(x);
  }
  for (const e of out.values()) {
    e.alts.sort((a, b) => a.stat.localeCompare(b.stat) || a.line - b.line);
    e.esports.sort((a, b) => a.stat.localeCompare(b.stat));
  }
  return [...out.values()];
}

/** How many lines a player has, across every source. */
export const lineCount = (e: PlayerEntry) => e.props.length + e.alts.length + e.esports.length;

/**
 * Players matching a search, best match first: name starts with it, then a
 * word in the name does, then anywhere in the name, then the team. Ties go
 * to the sooner game.
 */
export function searchPlayers(entries: PlayerEntry[], query: string, limit = 40): PlayerEntry[] {
  const q = normName(query).trim();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: { e: PlayerEntry; s: number }[] = [];
  for (const e of entries) {
    const name = normName(e.name);
    const team = normName(e.team ?? "");
    let s: number | null = null;
    if (name.startsWith(q)) s = 0;
    else if (name.split(/\s+/).some((w) => w.startsWith(q))) s = 1;
    else if (words.every((w) => name.includes(w)) || name.replace(/ /g, "").includes(q.replace(/ /g, ""))) s = 2;
    else if (team && (team === q || team.startsWith(q))) s = 3;
    if (s != null) scored.push({ e, s });
  }
  scored.sort((a, b) => a.s - b.s || t(a.e.startsAt) - t(b.e.startsAt) || lineCount(b.e) - lineCount(a.e));
  return scored.slice(0, limit).map((x) => x.e);
}

/** The side the market leans to on a prop, and its chance. */
export function lean(p: PlayerProp): { side: "over" | "under"; chance: number } | null {
  const o = p.over?.fair ?? null;
  const u = p.under?.fair ?? null;
  if (o == null && u == null) return null;
  if (u == null || (o != null && o >= u)) return { side: "over", chance: o! };
  return { side: "under", chance: u };
}
