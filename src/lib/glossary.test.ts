import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GLOSSARY, GLOSSARY_SECTIONS, glossary, type TermId } from "@/lib/glossary";

describe("glossary", () => {
  const ids = Object.keys(GLOSSARY) as TermId[];

  it("lists every word on the page exactly once", () => {
    const listed = GLOSSARY_SECTIONS.flatMap((s) => s.ids);
    assert.deepEqual([...listed].sort(), [...ids].sort());
  });

  it("keeps meanings short enough for a pop-up", () => {
    for (const id of ids) {
      const { term, def } = glossary(id);
      assert.ok(def.length <= 190, `${term}: ${def.length} characters`);
      assert.match(def, /\.$/, term);
    }
  });
});
