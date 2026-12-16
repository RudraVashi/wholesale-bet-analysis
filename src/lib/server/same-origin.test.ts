import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isSameOrigin } from "@/lib/server/same-origin";

const ask = (headers: Record<string, string>) => isSameOrigin({ headers: new Headers({ host: "192.168.1.20:43128", ...headers }) });

describe("requests from the desk's own pages", () => {
  it("go by what the browser says where it says it", () => {
    assert.equal(ask({ "sec-fetch-site": "same-origin" }), true);
    assert.equal(ask({ "sec-fetch-site": "same-origin", origin: "http://192.168.1.20:43128" }), true);
    assert.equal(ask({ "sec-fetch-site": "cross-site", origin: "http://192.168.1.20:43128" }), false);
    assert.equal(ask({ "sec-fetch-site": "same-site", referer: "http://192.168.1.20:43128/" }), false);
    // Typed into the address bar.
    assert.equal(ask({ "sec-fetch-site": "none" }), false);
  });

  it("include the phone's, which says only the page it came from", () => {
    assert.equal(ask({ referer: "http://192.168.1.20:43128/" }), true);
    assert.equal(ask({ referer: "http://192.168.1.20:43128/slip?x=1", origin: "http://192.168.1.20:43128" }), true);
  });

  it("leave out another site's, whatever it hides", () => {
    assert.equal(ask({}), false);
    assert.equal(ask({ referer: "https://example.com/192.168.1.20:43128/" }), false);
    assert.equal(ask({ referer: "http://192.168.1.20:43127/" }), false);
    assert.equal(ask({ origin: "https://example.com", referer: "http://192.168.1.20:43128/" }), false);
    assert.equal(ask({ origin: "null" }), false);
    assert.equal(ask({ referer: "not an address" }), false);
  });
});
