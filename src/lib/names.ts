/** A name as plain letters and digits, so every source's spelling matches: "Nikola Jokić" and "nikola jokic". */
export function normName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The same without a Jr. or III and without spaces, which some sources add and others leave out. */
export const personKey = (s: string): string =>
  normName(s)
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/\s+/g, "");
