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

const DATA = "/h/.config/drover-herdr/souls", MOD = "/app/mods/drover-agents/souls";
const ctx = (soulDirs) => ({ drover: "/d", souls: DATA, soulDirs });

test("soulDirs: a data-dir soul wins over a legacy mod soul of the same name; existing mod souls still cover upgraded installs", async () => {
  host.files[`${DATA}/wrangler.md`] = "mine";
  host.files[`${MOD}/scout.md`] = "mod scout";
  host.files[`${MOD}/_herd.md`] = "mod herd";
  const dirs = await IO.soulDirs(["wrangler", "scout", "_herd"]);
  assert.equal(dirs.wrangler, DATA);
  assert.equal(dirs.scout, MOD);
  assert.equal(dirs._herd, MOD);
});

test("soulDirs: with no mod souls folder every missing soul resolves to the data dir, never the absent mod path", async () => {
  const dirs = await IO.soulDirs(["wrangler", "scout", "_herd"]);
  assert.deepEqual(dirs, { wrangler: DATA, scout: DATA, _herd: DATA });
});

test("soulDirs: an unreadable data-dir soul falls back to a legacy mod soul only when that file exists", async () => {
  host.readTextFile = async (p) => {
    if (p.startsWith(`${DATA}/`)) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    return host.files[p] ?? null;
  };
  assert.equal((await IO.soulDirs(["wrangler"])).wrangler, DATA, "no mod file: the data dir is still the answer");
  host.files[`${MOD}/wrangler.md`] = "mod wrangler";
  assert.equal((await IO.soulDirs(["wrangler"])).wrangler, MOD, "an upgraded install keeps its legacy fallback");
});

test("soulText: an absent mod soul is no error when the data dir is empty or missing", async () => {
  assert.equal(await IO.soulText("wrangler"), null);
  host.readTextFile = async () => { throw Object.assign(new Error("missing"), { code: "ENOENT" }); };
  assert.equal(await IO.soulText("wrangler"), null);
  host.readTextFile = async (p) => host.files[p] ?? null;
  host.files[`${DATA}/wrangler.md`] = "mine";
  assert.equal(await IO.soulText("wrangler"), "mine");
});

test("memberPrompt names the data-dir soul path the launch lookup provides", () => {
  const p = memberPrompt(null, { ...wrangler, role: "R" }, ctx({ wrangler: DATA, _herd: DATA }));
  assert.match(p, /follow it: \/h\/\.config\/drover-herdr\/souls\/wrangler\.md \(shared rules: \/h\/\.config\/drover-herdr\/souls\/_herd\.md\)/);
  const q = memberPrompt(null, { ...wrangler, role: "R" }, ctx(undefined));
  assert.match(q, /follow it: \/h\/\.config\/drover-herdr\/souls\/wrangler\.md \(shared rules: \/h\/\.config\/drover-herdr\/souls\/_herd\.md\)/);
});
