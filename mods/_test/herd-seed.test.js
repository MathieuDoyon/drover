// F8 (T-MXTQH021C7Q): nothing seeds a herd. The soul lookup still reads the data dir first.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { memberPrompt, AGENTS_KEY } from "../_lib/runs.js";

register("./hooks.js", import.meta.url);
const IO = await import("../_lib/io.js");

let host;
beforeEach(() => {
  host = globalThis.__host = { appHome: "/app", home: "/h", props: {}, notified: [], state: {}, agents: [], terminals: [], files: {}, readTextFile: async (p) => host.files[p] ?? null };
});
const saved = () => host.state[AGENTS_KEY];
const customized = () => ({ agents: [{ id: "mine", name: "Mine", command: "claude", instructions: "", version: 1 }], squads: [] });

test("no saved herd: the config reads empty and the read writes nothing", () => {
  assert.deepEqual(IO.loadConfig(), { agents: [], squads: [] });
  assert.equal(saved(), undefined);
});

test("a customized or deliberately emptied herd is never touched", () => {
  host.state[AGENTS_KEY] = customized();
  assert.deepEqual(IO.loadConfig(), customized());
  assert.deepEqual(saved(), customized());
  host.state[AGENTS_KEY] = { agents: [], squads: [] };
  assert.deepEqual(IO.loadConfig(), { agents: [], squads: [] });
  assert.deepEqual(saved(), { agents: [], squads: [] });
});

test("a corrupt saved herd reads empty but is not overwritten", () => {
  for (const bad of [{ agents: "x" }, { squads: [] }, [], "text", 0, { agents: [], squads: {} }]) {
    host.state[AGENTS_KEY] = bad;
    assert.deepEqual(IO.loadConfig(), { agents: [], squads: [] });
    assert.equal(saved(), bad);
  }
});

const wrangler = { id: "wrangler", name: "Wrangler", soul: "wrangler", command: "claude", instructions: "", version: 1 };

const ctx = (soulDirs) => ({ drover: "/d", souls: "/app/mods/drover-agents/souls", soulDirs });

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
