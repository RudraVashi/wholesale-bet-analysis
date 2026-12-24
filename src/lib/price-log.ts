import type { AppLine, AppSide } from "@/lib/apps";
import type { ExtraFeed, ExtraProp } from "@/lib/extra-books";
import type { BoardOffer, BoardPromo, BoardRead } from "@/lib/full-board";
import type { SavedLeague } from "@/lib/propline";
import type { ExtraSource, Side } from "@/lib/types";

/**
 * Every price the desk reads, kept, so an idea can be tried on what the desk really saw: a pick takes four
 * sportsbooks, and the finished games it used to be tested on have two. Each read of a league becomes one small
 * file with everything known of it from then on, so any moment can be put back together from the last file before
 * it, and one that's lost or damaged costs a few minutes of one league.
 *
 * Only PropLine's prices are kept, which its terms allow for research at home, and its spare's, which have to go
 * after 90 days (see KEEP in lib/server/price-log). They stay on this PC: never in the project's files, never online.
 * Pure: this packs them and puts them back. Times are kept to the second, as seconds before the file's own.
 */

type Ago = number | null;
/** Player, stat, game, start, team, opponent, when its game was read by itself, by whom, then six for each price: book, number, More, Less, last changed, last seen. */
type PackedProp = [string, string, string | null, Ago, string | 0, string | 0, Ago, ExtraSource | 0, (string | number | null)[]];
/** Id, player, stat, number, sides (0 is both), game, start, up since, team, opponent, no sportsbook prices it, when its game was read by itself. */
type PackedOffer = [string, string, string, number, Side | 0, string | 0, Ago, Ago, string | 0, string | 0, 0 | 1, Ago];
/** A discount's, and the number it was lowered from. */
type PackedPromo = [PackedOffer, number | null];
/** App, player, the app's name for them, PropLine's id for them, stat, number, start, More, Less, last seen, last changed, team, opponent, game. */
type PackedApp = [AppLine["app"], string, string | 0, string | 0, string, number, Ago, PackedSide, PackedSide, Ago, Ago, string | 0, string | 0, AppLine["game"] | 0];
/** What it pays, and its multiplier. */
type PackedSide = [number, (number | null)?] | 0;

/** One league's prices and PrizePicks' board, as they stood after a read. */
export interface PackedLines {
  v: 1;
  kind: "lines";
  at: string;
  league: string;
  feed: { source: ExtraSource; read: Ago; games: [string, Ago, Ago][]; props: PackedProp[] } | null;
  board: { read: Ago; whole: boolean; teams: Record<string, [string, string]>; offers: PackedOffer[]; promos: PackedPromo[] | null } | null;
}
/** One league's lines at the other apps. */
export interface PackedApps {
  v: 1;
  kind: "apps";
  at: string;
  league: string;
  read: Ago;
  lines: PackedApp[];
}

const clockAt = (at: string) => {
  const base = Math.floor(Date.parse(at) / 1000);
  return {
    ago: (iso: string | null | undefined): Ago => {
      const t = Date.parse(iso ?? "");
      return Number.isFinite(t) ? base - Math.floor(t / 1000) : null;
    },
    iso: (ago: Ago | undefined): string | null => (ago == null ? null : new Date((base - ago) * 1000).toISOString()),
  };
};

/** Whether any of this is the spare's, which can't be kept as long: a sportsbook's price, or a game it had only PrizePicks' numbers for. */
export const fromSpare = ({ feed }: SavedLeague): boolean => [feed, ...(feed?.props ?? []), ...(feed?.games ?? [])].some((x) => x?.source === "parlay");

export function packLines(league: string, { feed, board }: SavedLeague, at: string): PackedLines {
  const { ago } = clockAt(at);
  const teams: Record<string, [string, string]> = {};
  const offer = (o: BoardOffer): PackedOffer => {
    if (o.game && o.teams) teams[o.game] = o.teams;
    return [o.id, o.player, o.stat, o.line, o.sides.length === 1 ? o.sides[0]! : 0, o.game ?? 0, ago(o.startsAt), ago(o.since), o.team ?? 0, o.opponent ?? 0, o.unpriced ? 1 : 0, ago(o.at)];
  };
  const [offers, promos] = [board?.offers.map(offer) ?? [], board?.promos?.map((o): PackedPromo => [offer(o), o.from]) ?? null];
  return {
    v: 1,
    kind: "lines",
    at,
    league,
    feed: feed
      ? {
          source: feed.source,
          read: ago(feed.fetchedAt),
          games: (feed.games ?? []).map((g) => [g.id, ago(g.startsAt), ago(g.readAt)]),
          props: feed.props.map((p) => [
            p.player,
            p.stat,
            p.game ?? null,
            ago(p.startsAt),
            p.team ?? 0,
            p.opponent ?? 0,
            ago(p.fetchedAt),
            p.source ?? 0,
            p.prices.flatMap((x) => [x.book, x.line, x.over, x.under, ago(x.changedAt), ago(x.seenAt)]),
          ]),
        }
      : null,
    board: board ? { read: ago(board.at), whole: board.whole === true, teams, offers, promos } : null,
  };
}

export function unpackLines({ at, league, feed, board }: PackedLines): SavedLeague {
  const { iso } = clockAt(at);
  const prop = ([player, stat, game, start, team, opponent, read, source, flat]: PackedProp): ExtraProp => ({
    league,
    player,
    stat,
    startsAt: iso(start),
    game,
    ...(team ? { team } : {}),
    ...(opponent ? { opponent } : {}),
    prices: Array.from({ length: flat.length / 6 }, (_, i) => {
      const [book, line, over, under, changed, seen] = flat.slice(i * 6, i * 6 + 6) as [string, number, number, number, Ago, Ago];
      return { book, line, over, under, changedAt: iso(changed), ...(seen == null ? {} : { seenAt: iso(seen)! }) };
    }),
    ...(read == null ? {} : { fetchedAt: iso(read)! }),
    ...(source ? { source } : {}),
  });
  const offer = ([id, player, stat, line, side, game, start, since, team, opponent, unpriced, seen]: PackedOffer): BoardOffer => ({
    id,
    league,
    player,
    stat,
    line,
    sides: side ? [side] : ["over", "under"],
    startsAt: iso(start)!,
    ...(game ? { game } : {}),
    ...(since == null ? {} : { since: iso(since)! }),
    ...(team ? { team } : {}),
    ...(opponent ? { opponent } : {}),
    ...(game && board!.teams[game] ? { teams: board!.teams[game] } : {}),
    ...(unpriced ? { unpriced: true } : {}),
    ...(seen == null ? {} : { at: iso(seen)! }),
  });
  const saved: SavedLeague = { feed: undefined, board: undefined };
  if (feed) {
    saved.feed = {
      source: feed.source,
      league,
      fetchedAt: iso(feed.read)!,
      props: feed.props.map(prop),
      games: feed.games.map(([id, start, read]) => ({ id, startsAt: iso(start)!, readAt: iso(read)! })),
    } satisfies ExtraFeed;
  }
  if (board) {
    saved.board = {
      at: iso(board.read)!,
      ...(board.whole ? { whole: true } : {}),
      offers: board.offers.map(offer),
      ...(board.promos ? { promos: board.promos.map(([o, from]): BoardPromo => ({ ...offer(o), from })) } : {}),
    } satisfies BoardRead;
  }
  return saved;
}

export function packApps(league: string, read: { at: string; lines: AppLine[] }, at: string): PackedApps {
  const { ago } = clockAt(at);
  const side = (s: AppSide | undefined): PackedSide => (!s ? 0 : s.times == null ? [s.pays] : [s.pays, s.times]);
  return {
    v: 1,
    kind: "apps",
    at,
    league,
    read: ago(read.at),
    lines: read.lines.map((l) => [l.app, l.player, l.as ?? 0, l.who ?? 0, l.stat, l.line, ago(l.startsAt), side(l.over), side(l.under), ago(l.seenAt), ago(l.since), l.team ?? 0, l.opponent ?? 0, l.game ?? 0]),
  };
}

/** The lines as they were, without the apps' own ids for them. */
export function unpackApps({ at, league, read, lines }: PackedApps): { at: string; lines: AppLine[] } {
  const { iso } = clockAt(at);
  const side = (s: PackedSide): AppSide | undefined => (s ? { pays: s[0], ...(s[1] == null ? {} : { times: s[1] }) } : undefined);
  return {
    at: iso(read)!,
    lines: lines.map(([app, player, as, who, stat, line, start, more, less, seen, since, team, opponent, game]) => {
      const [over, under] = [side(more), side(less)];
      return {
        app,
        league,
        player,
        ...(as ? { as } : {}),
        ...(who ? { who } : {}),
        ...(team ? { team } : {}),
        ...(opponent ? { opponent } : {}),
        ...(game ? { game } : {}),
        stat,
        line,
        startsAt: iso(start)!,
        ...(over ? { over } : {}),
        ...(under ? { under } : {}),
        seenAt: iso(seen)!,
        ...(since == null ? {} : { since: iso(since)! }),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// The files

/**
 * `rules`: what else a chance hangs on, saved when it changes: the settings, the payouts, what the desk has learned and
 * who's hurt. `scores`: how each line of a game day turned out, worked out from the rest the morning after.
 */
export type LogKind = "lines" | "apps" | "rules" | "scores";
/** A file of the log, by its name. */
export interface LogFile {
  at: number;
  league: string;
  kind: LogKind;
  /** Holds prices from the spare, so it has to go sooner. */
  spare: boolean;
}

/** "2026-12-24T01-33-12-345Z_NBA_lines.json.br", with "+spare" where it applies. A name sorts by its time. */
export const logName = ({ at, league, kind, spare }: LogFile): string => `${new Date(at).toISOString().replace(/[:.]/g, "-")}_${league}_${kind}${spare ? "+spare" : ""}.json.br`;

export function readLogName(name: string): LogFile | null {
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z_([A-Z0-9]+)_(lines|apps|rules|scores)(\+spare)?\.json\.br$/.exec(name);
  return m ? { at: Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`), league: m[6]!, kind: m[7] as LogKind, spare: m[8] != null } : null;
}
