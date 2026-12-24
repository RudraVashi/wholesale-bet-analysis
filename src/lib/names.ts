/** A name as plain letters and digits, so every source's spelling matches: "Nikola Jokić" and "nikola jokic". */
export function normName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const SUFFIX = /^(jr|sr|ii|iii|iv|v)$/;
const words = (s: string) => {
  // "Tre' Harris" and "De'Aaron" are one word each, not two.
  const w = normName(s.replace(/['’`.]/g, "")).split(" ").filter(Boolean);
  return w.length > 1 && SUFFIX.test(w.at(-1)!) ? w.slice(0, -1) : w;
};

/** A player's last name, for a search that doesn't know the first name as written: "Oronde Gadsden II" is "Gadsden". */
export const lastName = (s: string): string => words(s).at(-1) ?? "";

/** The same as it's written, to say who: "Jokić", "Gadsden". */
export const surname = (s: string): string => s.trim().replace(/ (jr|sr|ii|iii|iv|v)\.?$/i, "").split(" ").at(-1) ?? s;

/**
 * Who a name means among people found by a search: the same name, best on the same team; or failing
 * that the only one on the team with the same last name and first letter ("Alexandre Sarr" is listed
 * as Alex, "Kevin Concepcion" as KC). Nobody when more than one fits. `onTeam` says whether someone
 * plays for the team the name came with, null when that isn't known.
 */
export function whoIs<T extends { name: string }>(found: T[], name: string, onTeam: (who: T) => boolean | null): T | null {
  const key = (s: string) => words(s).join("");
  const same = found.filter((f) => key(f.name) === key(name));
  if (same.length) return same.find((f) => onTeam(f)) ?? same[0]!;
  const alike = found.filter((f) => onTeam(f) && lastName(f.name) === lastName(name) && words(f.name)[0]?.[0] === words(name)[0]?.[0]);
  return alike.length === 1 ? alike[0]! : null;
}

/** The same without a Jr. or III and without spaces, which some sources add and others leave out. */
export const personKey = (s: string): string =>
  normName(s)
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/\s+/g, "");
