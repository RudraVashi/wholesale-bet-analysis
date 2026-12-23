import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SETTINGS, mergeSettings } from "@/lib/settings";

describe("the apps you use", () => {
  const apps = (saved: Parameters<typeof mergeSettings>[0]) => mergeSettings(saved).apps;

  it("starts with every app the desk knows", () => {
    assert.deepEqual(apps(null), ["underdog", "sleeper", "dabble"]);
    assert.deepEqual(apps({ bankroll: 500 }), ["underdog", "sleeper", "dabble"]);
  });

  it("starts one the desk has learned since as on, and leaves out what you turned off", () => {
    assert.deepEqual(apps({ apps: ["underdog"] }), ["underdog", "dabble"]);
    assert.deepEqual(apps({ apps: [] }), ["dabble"]);
  });

  it("keeps an app off once you've turned it off", () => {
    // What Settings saves: everything there is, with the change on top.
    const saved = { ...mergeSettings({ apps: ["underdog"] }), apps: ["underdog" as const] };
    assert.deepEqual(saved.appsAsked, DEFAULT_SETTINGS.apps);
    assert.deepEqual(apps(JSON.parse(JSON.stringify(saved))), ["underdog"]);
  });
});
