import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, it } from "node:test";
import { promisify } from "node:util";

/** What a pretend evening came to (see extra-books.evening.ts). Server code only loads under Next's own condition, so each runs by itself. */
interface Evening {
  boards: number;
  /** Games on a board just read, those with a sportsbook price that still counted, and those with Pinnacle's. */
  onBoard: number;
  priced: number;
  pinnacle: number;
  /** Times something was still due right after a read. */
  stillDue: number;
  /** OddsPapi requests within half a second of the one before. */
  tooSoon: number;
  counts: { units: number; requests: number };
  desk: { units: number; requests: number };
  known: string[];
  asked: { at: string; what: string }[];
}

const evening = async (how = ""): Promise<Evening> => {
  const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "src/lib/server/extra-books.evening.ts", how]);
  return JSON.parse(stdout) as Evening;
};

/** Holds for every evening. */
function sound(e: Evening) {
  assert.ok(e.boards >= 3, `${e.boards} boards`);
  assert.equal(e.priced, e.onBoard, "every game on a board just read has a sportsbook price that counts");
  assert.equal(e.stillDue, 0);
  assert.equal(e.tooSoon, 0);
  assert.deepEqual(e.desk, e.counts, "the desk counts what the sources count");
  assert.ok(!e.known.includes("n-called-off"));
}
const minutes = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));

describe("reading the sportsbooks and PrizePicks' board through an evening", { concurrency: true }, () => {
  it("reads each game's prices and Pinnacle's with the board", async () => {
    const e = await evening();
    sound(e);
    assert.equal(e.pinnacle, e.onBoard);
    for (const [i, a] of e.asked.entries()) if (a.what === "board") assert.ok(e.asked.slice(i).some((b) => b.at === a.at && b.what === "pinnacle"), `Pinnacle after the board of ${a.at}`);
    // A game the sportsbooks listed later is found, and one they list without prices is read again until it has some.
    assert.ok(e.asked.some((a) => /^sgo league .*n-late-listed/.test(a.what)));
    assert.ok(e.asked.some((a) => a.at > "18:00" && /^sgo games .*h-late-prices/.test(a.what)));
  });

  it("waits after a failure, and for as long as it's told to", async () => {
    const e = await evening();
    const wait = (after: string) => {
      const i = e.asked.findIndex((a) => a.what === after);
      const next = e.asked.slice(i + 1).find((a) => a.what.startsWith("sgo"));
      assert.ok(i >= 0 && next, after);
      return minutes(next.at) - minutes(e.asked[i]!.at);
    };
    assert.equal(wait("sgo fails"), 10);
    assert.ok(wait("sgo slow down") >= 20);
  });

  it("holds up with a page open all day", async () => {
    sound(await evening("page"));
  });

  it("starts from nothing: the list of markets, the board, then Pinnacle", async () => {
    const e = await evening("fresh");
    sound(e);
    const papi = e.asked.filter((a) => !a.what.startsWith("sgo")).map((a) => a.what);
    assert.deepEqual(papi.slice(0, 3), ["list", "board", "pinnacle"]);
    assert.equal(papi.filter((w) => w === "list").length, 1);
  });

  it("reads the list of markets again when the board doesn't fit it", async () => {
    const e = await evening("outdated");
    sound(e);
    const papi = e.asked.filter((a) => !a.what.startsWith("sgo")).map((a) => a.what);
    assert.deepEqual(papi.slice(0, 4), ["board", "list", "board", "pinnacle"]);
  });
});
