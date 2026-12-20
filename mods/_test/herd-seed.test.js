// F7 (T-MXTQGX8LG10): a machine with no saved herd writes the built-in defaults once; the soul lookup reads the data dir first.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { DEFAULT_CONFIG, memberPrompt, AGENTS_KEY } from "../_lib/runs.js";

register("./hooks.js", import.meta.url);
const IO = await import("../_lib/io.js");

let host;
beforeEach(() => {
  host = globalThis.__host = { appHome: "/app", home: "/h", props: {}, notified: [], state: {}, agents: [], terminals: [], files: {}, readTextFile: async (p) => host.files[p] ?? null };
});
const saved = () => host.state[AGENTS_KEY];
const customized = () => ({ agents: [{ id: "mine", name: "Mine", command: "claude", instructions: "", version: 1 }], squads: [] });

test("seedHerd: a fresh profile saves the 13 agents and 5 squads one time", () => {
  assert.equal(IO.seedHerd(), true);
  assert.equal(saved().agents.length, 13);
  assert.equal(saved().squads.length, 5);
  assert.deepEqual(saved(), DEFAULT_CONFIG);
});

test("seedHerd: a second run changes nothing", () => {
  IO.seedHerd();
  const first = saved();
  assert.equal(IO.seedHerd(), false);
  assert.equal(saved(), first);
});

test("seedHerd: a customized herd is never touched", () => {
  host.state[AGENTS_KEY] = customized();
  const before = saved();
  assert.equal(IO.seedHerd(), false);
  assert.equal(saved(), before);
});

test("seedHerd: a deliberately emptied herd is not restored, and a deleted default does not come back", () => {
  host.state[AGENTS_KEY] = { agents: [], squads: [] };
  assert.equal(IO.seedHerd(), false);
  assert.deepEqual(saved(), { agents: [], squads: [] });
  const noScout = { agents: DEFAULT_CONFIG.agents.filter((a) => a.id !== "scout"), squads: DEFAULT_CONFIG.squads.filter((s) => s.id !== "scouting") };
  host.state[AGENTS_KEY] = noScout;
  assert.equal(IO.seedHerd(), false);
  assert.equal(saved(), noScout);
});

test("seedHerd: a corrupt saved herd is not overwritten", () => {
  for (const bad of [{ agents: "x" }, { squads: [] }, [], "text", 0, { agents: [], squads: {} }]) {
    host.state[AGENTS_KEY] = bad;
    assert.equal(IO.seedHerd(), false);
    assert.equal(saved(), bad);
  }
});

const ctx = (soulDirs) => ({ drover: "/d", souls: "/app/mods/drover-agents/souls", soulDirs });
const wrangler = DEFAULT_CONFIG.agents.find((a) => a.id === "wrangler");

test("soulDirs: a data-dir soul wins over the mod soul of the same name; others fall back to the mod folder", async () => {
  host.files["/h/.config/drover-herdr/souls/wrangler.md"] = "mine";
  const dirs = await IO.soulDirs(["wrangler", "scout", "_herd"]);
  assert.equal(dirs.wrangler, "/h/.config/drover-herdr/souls");
  assert.equal(dirs.scout, "/app/mods/drover-agents/souls");
  assert.equal(dirs._herd, "/app/mods/drover-agents/souls");
});

test("soulDirs: an unreadable data-dir soul falls back to the mod soul", async () => {
  host.readTextFile = async () => { throw new Error("EACCES"); };
  assert.equal((await IO.soulDirs(["wrangler"])).wrangler, "/app/mods/drover-agents/souls");
});

test("memberPrompt names the data-dir soul path when the lookup found one, the mod path otherwise", () => {
  const p = memberPrompt(null, { ...wrangler, role: "R" }, ctx({ wrangler: "/data/souls", _herd: "/app/mods/drover-agents/souls" }));
  assert.match(p, /follow it: \/data\/souls\/wrangler\.md \(shared rules: \/app\/mods\/drover-agents\/souls\/_herd\.md\)/);
  const q = memberPrompt(null, { ...wrangler, role: "R" }, ctx(undefined));
  assert.match(q, /follow it: \/app\/mods\/drover-agents\/souls\/wrangler\.md \(shared rules: \/app\/mods\/drover-agents\/souls\/_herd\.md\)/);
});
