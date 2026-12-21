// F6 review 2 (T-MXTQGZLC3XI): the apply path of the FactoryImport dialog, with the REAL soul facts, writer and remover over an in-memory host.
// Only the catalog (url/read) is a stub. One sequence, one gate before the publish, one cleanup path.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const { default: Agents } = await import("../drover-agents/main.js");
const IO = await import("../_lib/io.js");
const { factoryTree } = await import("../_lib/factory-export.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const { until, drain } = await import(new URL("./stubs/until.js", import.meta.url).href);
(await import("../_lib/config.js")).setSettings("drover-agents", {});

const C1 = "a".repeat(40), C2 = "b".repeat(40);
const URL1 = "https://github.com/acme/factory/tree/main/factory";
const APP = "/app", HOME = "/h";
const DATA = `${HOME}/.config/drover-herdr/souls`, MOD = `${APP}/mods/drover-agents/souls`;
const SOUL_A = "# Soul: Analyst (a)\nCareful.\n";

const fcfg = (cmd = "claude --model one", withSoul = true) => ({
  agents: [{ id: "analyst", name: "Analyst", ...(withSoul ? { soul: "analyst" } : {}), command: cmd, version: 1 }],
  squads: [{ id: "team", name: "Team", leader: "analyst", members: [], version: 1 }],
});
const tree = (cfg = fcfg(), souls = { analyst: SOUL_A }) => { const r = factoryTree(cfg, { souls, name: "T" }); assert.equal(r.ok, true, JSON.stringify(r)); return r.files; };
const fetched = (files, over = {}) => ({ state: "fresh", commit: C1, fetchedAt: 1, lastTry: 1, error: null, message: "", files, count: { agents: 1, squads: 1 }, url: "https://github.com/acme/factory", ...over });
const S = IO.factoryServices;
const realFacts = S.facts; // once: the services object is shared by every test

let host, files, sets, current, gate, rmFail, throwSet, factsHook, readHook, removed;
beforeEach(() => {
  files = new Map([[`${MOD}/_herd.md`, "mod herd"]]);
  sets = []; removed = []; rmFail = false; throwSet = false; factsHook = null; readHook = null; gate = null;
  current = fetched(tree());
  const state = new Proxy({ "drover.agents": { agents: [], squads: [] }, "drover.projects": [], "drover.runs": [] }, { set(o, k, v) { if (throwSet) throw new Error("publish failed"); sets.push(k); o[k] = v; return true; } });
  host = globalThis.__host = {
    props: {}, state, notified: [], closeCalls: [], home: HOME, appHome: APP, terminals: [], closeOverlay() {}, openOverlay() {},
    readTextFile: async (p) => (files.has(p) ? files.get(p) : null),
    writeTextFile: async (p, text, expected) => {
      if (expected === null && files.has(p)) throw Object.assign(new Error("exists"), { code: "EEXIST" });
      files.set(p, text);
      if (gate) await gate; // paused INSIDE the writer: the file exists, the writer has not returned
    },
    exec: async (cmd, args) => {
      if (cmd === "rm") { removed.push(args); if (rmFail) return { code: 1, stderr: "denied" }; for (const a of args) files.delete(a); return { code: 0 }; }
      return { code: 0 };
    },
  };
  S.url = () => URL1;
  let reads = 0;
  S.read = async () => { reads++; if (readHook) await readHook(reads); return current; };
  S.refresh = async () => current;
  S.facts = async (...a) => { if (factsHook) await factsHook(); return realFacts(...a); };
});
const pause = () => { let go; gate = new Promise((r) => { go = r; }); return () => { gate = null; go(); }; };

const open = async () => {
  host.props = { overlay: "ov", factoryImport: true };
  const cx = { timer: { after() {}, every() {} }, notify() {}, stop_propagation() {}, spawn: (fn) => Promise.resolve().then(() => fn(cx)) };
  const v = new Agents(); v.init({}, cx);
  await until(() => v.dialog.phase === "ready", "preview");
  return { v, cx };
};
const findNode = (n, id) => (n.id === id ? n : n.kids.map((k) => findNode(k, id)).find(Boolean));
const draw = (v, cx) => { globalThis.__rec = { ids: [], texts: [], inputs: [], textareas: [] }; try { const root = v.render(cx)[NODE]; return { root, text: globalThis.__rec.texts.join("\n") }; } finally { globalThis.__rec = undefined; } };
const clickImport = (v, cx) => findNode(draw(v, cx).root, "import").args.on_click[0]({}, cx);
const idle = async (v) => { await until(() => !v.dialog.busy, "idle"); await drain(); };
const RETAINED = (n) => `Import did not finish. ${n} new soul files were saved; no agents or squads were added. Review the retained files before retrying.`;

test("happy path: souls written, config published once, created souls stay", async () => {
  const { v, cx } = await open();
  clickImport(v, cx);
  await until(() => v.dialog.phase === "done", "done");
  assert.deepEqual(sets, ["drover.agents"]);
  assert.equal(files.get(`${DATA}/analyst.md`), SOUL_A);
  assert.equal(host.state["drover.agents"].agents[0].origin.commit, C1);
});

test("factory _herd.md is imported create-only with the agent souls", async () => {
  files.delete(`${MOD}/_herd.md`); // a clean install has no legacy shared-rules file
  const herd = "# Shared rules\nUse hc.\n";
  current = fetched(tree(fcfg(), { analyst: SOUL_A, _herd: herd }));
  const { v, cx } = await open();
  clickImport(v, cx);
  await until(() => v.dialog.phase === "done", "done");
  assert.equal(files.get(`${DATA}/analyst.md`), SOUL_A);
  assert.equal(files.get(`${DATA}/_herd.md`), herd);
  assert.deepEqual(sets, ["drover.agents"]);
});


const dataFile = `${DATA}/analyst.md`;
const noRm = () => assert.deepEqual(removed, [], "no file is ever deleted by the import");
const wording = (v, cx) => { const t = draw(v, cx).text; assert.ok(!/nothing was changed|were removed|nothing was imported/i.test(t), `no removal wording: ${t.slice(-300)}`); return t; };

test("R3-1: the owner edits the new soul before the writer returns: refused, the edit survives and is reported, nothing is deleted", async () => {
  const { v, cx } = await open();
  const go = pause();
  clickImport(v, cx);
  await until(() => files.has(dataFile), "written");
  files.set(dataFile, "OWNER EDIT\n");
  go();
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(files.get(dataFile), "OWNER EDIT\n");
  assert.ok(wording(v, cx).includes(RETAINED(1)));
  noRm();
});

test("R3-1: a refusal after the write (same commit, changed command) keeps the new soul file and says so", async () => {
  const { v, cx } = await open();
  const go = pause();
  clickImport(v, cx);
  await until(() => files.has(dataFile), "written");
  current = fetched(tree(fcfg("claude --model two")));
  go();
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(host.state["drover.agents"].agents.length, 0, "the old command is not published");
  assert.equal(files.get(dataFile), SOUL_A, "kept");
  assert.ok(wording(v, cx).includes(RETAINED(1)));
  assert.ok(draw(v, cx).text.includes("claude --model two"), "the new plan is shown");
  noRm();
});

test("R3-1: a new soul deleted during the write window is refused and reported", async () => {
  const { v, cx } = await open();
  const go = pause();
  clickImport(v, cx);
  await until(() => files.has(dataFile), "written");
  files.delete(dataFile);
  go();
  await idle(v);
  assert.deepEqual(sets, []);
  assert.ok(wording(v, cx).includes(RETAINED(1)));
  noRm();
});

test("R3-1: the facts read throwing after the souls were written keeps them and reports exactly", async () => {
  const { v, cx } = await open();
  let n = 0;
  factsHook = async () => { n++; if (n === 3) throw new Error("boom"); }; // 1-2: the confirm plan (two reads), 3: the first read after the write
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(files.get(dataFile), SOUL_A);
  assert.ok(wording(v, cx).includes(RETAINED(1)));
  noRm();
});

test("R3-1: the publish throwing keeps the new soul and reports exactly", async () => {
  const { v, cx } = await open();
  throwSet = true;
  clickImport(v, cx);
  await idle(v);
  assert.equal(files.get(dataFile), SOUL_A);
  assert.equal(host.state["drover.agents"].agents.length, 0);
  assert.ok(wording(v, cx).includes(RETAINED(1)));
  noRm();
});

test("R3-1: a failed write reports what was created and keeps it (a rollback never runs)", async () => {
  const { v, cx } = await open();
  const real = host.writeTextFile;
  host.writeTextFile = async () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); };
  clickImport(v, cx);
  await idle(v);
  host.writeTextFile = real;
  assert.deepEqual(sets, []);
  assert.match(draw(v, cx).text, /ENOSPC/);
  noRm();
});

test("R3-2: gate first: a changed catalog during the confirm plan is refused before any file is written", async () => {
  const { v, cx } = await open();
  let n = 0;
  readHook = async () => { n++; if (n === 2) current = fetched(tree(fcfg("claude --model two"))); }; // between the two reads of the first plan
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(files.has(dataFile), false, "nothing was written");
});

test("R3-3: a same-commit, same-metadata command change during the FINAL catalog read is refused", async () => {
  const { v, cx } = await open();
  let n = 0;
  readHook = async () => { n++; if (n === 4) current = fetched(tree(fcfg("claude --model codex-two"))); }; // reads: 1-2 confirm plan, 3-4 final plan
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(host.state["drover.agents"].agents.length, 0, "the old command is not published");
  assert.ok(wording(v, cx).includes(RETAINED(1)));
  noRm();
});

test("R3-3: a local soul edited during the final catalog read (variant B) is refused", async () => {
  const { v, cx } = await open();
  let n = 0;
  readHook = async () => { n++; if (n === 4) files.set(dataFile, "OWNER EDIT AFTER FACTS\n"); };
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(files.get(dataFile), "OWNER EDIT AFTER FACTS\n");
  noRm();
});

test("R3-3: two local-fact reads that differ refuse the confirm before any write", async () => {
  const { v, cx } = await open();
  let n = 0;
  factsHook = async () => { n++; if (n === 2) files.set(`${MOD}/_herd.md`, "mod herd, edited between the reads"); };
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(files.has(dataFile), false);
});

test("R3-3: a refresh A to B during the first of the final fact reads is refused (the catalog is read again after it)", async () => {
  const { v, cx } = await open();
  let n = 0;
  factsHook = async () => { n++; if (n === 3) current = fetched(tree(fcfg("claude --model two")), { commit: C2 }); };
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
  assert.equal(host.state["drover.agents"].agents.length, 0);
});

test("R3-3: with no new souls the same refresh is refused", async () => {
  current = fetched(tree(fcfg("claude --model one", false), {}));
  const { v, cx } = await open();
  let n = 0;
  readHook = async () => { n++; if (n === 4) current = fetched(tree(fcfg("claude --model two", false), {}), { commit: C2 }); };
  clickImport(v, cx);
  await idle(v);
  assert.deepEqual(sets, []);
});

test("R3-1: no code path of the import deletes a file: the glue has no rm", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../_lib/io.js", import.meta.url), "utf8");
  const glue = src.slice(src.indexOf("// ---- Factory import UI glue"));
  assert.ok(glue.length > 1000);
  assert.ok(!/"rm"|removeSouls|unlink/.test(glue), "the factory glue never deletes");
  assert.equal(IO.factoryServices.removeSouls, undefined);
});
