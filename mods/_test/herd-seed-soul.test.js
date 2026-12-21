// F7 review fix (T-MXTQGX8LG10): the data-dir soul wins in the editor's Open soul and in the share fingerprints, as it does at launch.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFile } from "node:fs/promises";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const IO = await import("../_lib/io.js");
const HE = await import("../_lib/herd-export.js");
const { default: Agents } = await import("../drover-agents/main.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);
(await import("../_lib/config.js")).setSettings("drover-agents", {});
const findNode = (n, id) => (n.id === id ? n : n.kids.map((k) => findNode(k, id)).find(Boolean));

let app, hm, host, dataSouls, modSouls;
const put = (dir, name, text) => writeFileSync(join(dir, `${name}.md`), text);
beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), "soul-app-")); hm = mkdtempSync(join(tmpdir(), "soul-home-"));
  modSouls = join(app, "mods/drover-agents/souls"); dataSouls = join(hm, ".config/drover-herdr/souls");
  mkdirSync(modSouls, { recursive: true }); mkdirSync(dataSouls, { recursive: true });
  put(modSouls, "_herd", "mod herd"); put(modSouls, "wrangler", "mod wrangler");
  host = globalThis.__host = { appHome: app, home: hm, props: {}, state: { "drover.agents": { agents: [{ id: "wrangler", name: "W", soul: "wrangler", command: "claude", instructions: "", version: 1 }, { id: "mine", name: "M", soul: "mine", command: "claude", instructions: "", version: 1 }], squads: [] } }, notified: [], closeCalls: [], calls: [],
    readTextFile: async (p) => { try { return await readFile(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } },
    exec: async (cmd, args) => { host.calls.push([cmd, ...args]); return { code: 0 }; } };
});

test("UI share: the hash of an overridden soul and of a data-only soul comes from the data dir; a data _herd.md counts", async () => {
  put(dataSouls, "wrangler", "my wrangler"); put(dataSouls, "mine", "my own");
  const h = await IO.localSoulHashes(["wrangler", "mine"]);
  assert.equal(h.wrangler, HE.soulHash("my wrangler", "mod herd"));
  assert.equal(h.mine, HE.soulHash("my own", "mod herd"));
  put(dataSouls, "_herd", "my herd");
  assert.equal((await IO.localSoulHashes(["wrangler"])).wrangler, HE.soulHash("my wrangler", "my herd"));
});

test("UI share: with no data-dir soul the mod soul is hashed as before", async () => {
  assert.equal((await IO.localSoulHashes(["wrangler"])).wrangler, HE.soulHash("mod wrangler", "mod herd"));
});

test("CLI share: soulFacts uses the same data-first souls, including a data-only soul named by a saved agent", async () => {
  put(dataSouls, "wrangler", "my wrangler"); put(dataSouls, "mine", "my own");
  const r = await IO.soulFacts();
  assert.equal(r.localSouls.wrangler, HE.soulHash("my wrangler", "mod herd"));
  assert.equal(r.localSouls.mine, HE.soulHash("my own", "mod herd"));
});

test("clean runtime: with no mod souls folder the data dir is read without error; a soul without shared rules hashes against empty shared rules", async () => {
  rmSync(modSouls, { recursive: true, force: true });
  put(dataSouls, "wrangler", "my wrangler");
  assert.equal((await IO.localSoulHashes(["wrangler"])).wrangler, HE.soulHash("my wrangler", ""));
  const r = await IO.soulFacts();
  assert.equal(r.error, undefined);
  assert.equal(r.localSouls.wrangler, HE.soulHash("my wrangler", ""));
  const dirs = await IO.soulDirs(["wrangler", "_herd"]);
  assert.equal(dirs.wrangler, dataSouls);
  assert.equal(dirs._herd, dataSouls);
});

test("Agent editor: Open soul opens the data-dir soul when there is one, the mod soul otherwise", async () => {
  put(dataSouls, "wrangler", "my wrangler");
  for (const [agent, want] of [["wrangler", join(dataSouls, "wrangler.md")], ["mine", join(dataSouls, "mine.md")]]) {
    if (agent === "mine") put(dataSouls, "mine", "x");
    host.props = { overlay: "ov", agent };
    const cx = { timer: { after() {}, every() {} }, notify() {}, stop_propagation() {}, spawn(fn) { return Promise.resolve().then(() => fn(cx)); } };
    const v = new Agents(); v.init({}, cx);
    await until(() => v.dialog.soulDir !== undefined, "soul folder resolved");
    globalThis.__rec = { ids: [], texts: [], inputs: [] };
    const node = findNode(v.dialog.render(cx)[NODE], "soul");
    globalThis.__rec = undefined;
    host.calls.length = 0;
    node.args.on_click[0]({}, cx);
    await until(() => host.calls.length === 1, "open called");
    assert.deepEqual(host.calls[0], ["open", "-t", want]);
  }
});

test("CLI share: soulFacts looks up data-dir souls by exact name only, by design; it never lists the data dir", async () => {
  put(dataSouls, "wrangler", "my wrangler");
  host.fsGuard = async (op, p) => { if (op === "readdir" && p.startsWith(dataSouls)) throw Object.assign(new Error("denied"), { code: "EACCES" }); };
  const r = await IO.soulFacts();
  assert.equal(r.error, undefined);
  assert.equal(r.localSouls.wrangler, HE.soulHash("my wrangler", "mod herd"));
});

test("CLI share: an absent legacy mod folder is never read through fs (runtime fs errors may carry no code)", async () => {
  rmSync(modSouls, { recursive: true, force: true });
  put(dataSouls, "wrangler", "my wrangler");
  host.fsGuard = async (op, p) => { if ((op === "readFile" || op === "readdir") && p.startsWith(modSouls)) throw new Error("absent without a code"); };
  const r = await IO.soulFacts();
  assert.equal(r.error, undefined);
  assert.equal(r.localSouls.wrangler, HE.soulHash("my wrangler", ""));
});

test("CLI import: a data-only soul that the incoming file names is found although no saved agent uses it", async () => {
  host.state["drover.agents"] = { agents: [], squads: [] };
  put(dataSouls, "mine", "my own");
  assert.equal((await IO.soulFacts()).localSouls.mine, undefined); // nothing names it yet
  const r = await IO.soulFacts(["mine"]);
  assert.equal(r.localSouls.mine, HE.soulHash("my own", "mod herd"));
});

test("Agent editor: a click before the soul lookup has settled opens nothing (never the mod copy)", async () => {
  put(dataSouls, "wrangler", "my wrangler");
  host.props = { overlay: "ov", agent: "wrangler" };
  const cx = { timer: { after() {}, every() {} }, notify() {}, stop_propagation() {}, spawn() {} }; // spawn holds: load() never runs
  const v = new Agents(); v.init({}, cx);
  globalThis.__rec = { ids: [], texts: [], inputs: [] };
  const node = findNode(v.dialog.render(cx)[NODE], "soul");
  globalThis.__rec = undefined;
  node.args.on_click[0]({}, cx);
  assert.deepEqual(host.calls, []);
});
