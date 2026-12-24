import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lastName, surname, whoIs } from "@/lib/names";

const list = (...who: [string, string][]) => who.map(([name, team]) => ({ name, team }));
const on = (team: string | null) => (p: { team: string }) => (team == null ? null : p.team === team);

describe("finding a player by name", () => {
  it("takes the last name without punctuation or a Jr.", () => {
    assert.deepEqual(["Tre' Harris", "Oronde Gadsden II", "Nikola Jokić", "De'Aaron Fox", "P.J. Washington Jr."].map(lastName), ["harris", "gadsden", "jokic", "fox", "washington"]);
    assert.deepEqual(["Oronde Gadsden II", "Nikola Jokić", "De'Aaron Fox", "P.J. Washington Jr.", "Shai Gilgeous-Alexander", "Nenê"].map(surname), ["Gadsden", "Jokić", "Fox", "Washington", "Gilgeous-Alexander", "Nenê"]);
  });

  it("takes the same name first, on the right team when two share it", () => {
    const found = list(["Jaylin Williams", "DEN"], ["Jaylin Williams", "OKC"], ["Jalen Williams", "OKC"]);
    assert.equal(whoIs(found, "Jaylin Williams", on("OKC")), found[1]);
    assert.equal(whoIs(found, "Jalen Williams", on("OKC")), found[2]);
    // Traded since ESPN last looked: still the same person.
    assert.equal(whoIs(found, "Jalen Williams", on("MIA")), found[2]);
    assert.equal(whoIs(list(["Tre' Harris", "LAC"]), "Tre Harris", on("LAC"))?.name, "Tre' Harris");
    assert.equal(whoIs(list(["Oronde Gadsden", "LAC"]), "Oronde Gadsden II", on("LAC"))?.name, "Oronde Gadsden");
  });

  it("knows a first name written another way, but only on the same team", () => {
    const found = list(["Alex Sarr", "WSH"], ["Olivier Sarr", "CLE"]);
    assert.equal(whoIs(found, "Alexandre Sarr", on("WSH")), found[0]);
    assert.equal(whoIs(found, "Alexandre Sarr", on("CLE")), null);
    assert.equal(whoIs(found, "Alexandre Sarr", on(null)), null);
    assert.equal(whoIs(list(["KC Concepcion", "CLE"]), "Kevin Concepcion", on("CLE"))?.name, "KC Concepcion");
  });

  it("picks nobody when two could be meant", () => {
    const found = list(["Jalen Williams", "OKC"], ["Jaylin Williams", "OKC"], ["Kenrich Williams", "OKC"]);
    assert.equal(whoIs(found, "J. Williams", on("OKC")), null);
    assert.equal(whoIs(found, "Franz Wagner", on("OKC")), null);
    assert.equal(whoIs([], "Anyone", on("OKC")), null);
  });
});
