// F6 (T-MXTQGZLC3XI): the FactoryImport dry run, Compare and the factory bar of the Agents & Squads panel.
// The fetch, the local facts and the soul writer are the one seam IO.factoryServices; the pure core (_lib/factory-view.js) runs for real.
// Layout is not under test: ids, texts and click handlers are (same idiom as agent-squad-editor-scroll.test.js).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import * as fs from "node:fs";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const { default: Agents } = await import("../drover-agents/main.js");
const IO = await import("../_lib/io.js");
const { factoryTree } = await import("../_lib/factory-export.js");
const { soulHash } = await import("../_lib/herd-export.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const { until, drain } = await import(new URL("./stubs/until.js", import.meta.url).href);
(await import("../_lib/config.js")).setSettings("drover-agents", {});

const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const C1 = "a".repeat(40);
const C2 = "b".repeat(40);
const URL1 = "https://github.com/acme/factory/tree/main/factory";
const LONG = `claude --model claude-sonnet-5-5 --append-system-prompt "${"x".repeat(3500)}"`;
const SOUL_ENG_IN = "# Soul: Engineer (builds)\nIncoming engineer text.\n";
const SOUL_ENG_LOCAL = "# Soul: Engineer (builds)\nMy own engineer text.\n";

const fcfg = () => ({
  agents: [
    { id: "analyst", name: "Analyst", soul: "analyst", command: "claude --model claude-sonnet-5-5", version: 1 },
    { id: "engineer", name: "Engineer", soul: "engineer", command: "claude --model incoming", version: 1 },
    { id: "same", name: "Same", soul: "same", command: "claude --model x", version: 1 },
    { id: "long", name: "Long", command: LONG, version: 1 },
  ],
  squads: [
    { id: "team", name: "Team", leader: "analyst", members: [{ agent: "analyst", role: "Analyst" }, { agent: "engineer", role: "Builder" }], version: 1 },
    { id: "old", name: "Old factory", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
    { id: "twin", name: "Twin", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
  ],
});
const tree = (cfg = fcfg()) => {
  const r = factoryTree(cfg, { souls: { analyst: "# Soul: Analyst (a)\nCareful.\n", engineer: SOUL_ENG_IN, same: "# Soul: Same (s)\nSame.\n", _herd: "# Herd\n" }, name: "T" });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.files;
};
const localCfg = () => ({
  agents: [
    { id: "engineer", name: "Engineer", soul: "engineer", command: "claude --model local", instructions: "local extra", version: 1 },
    { id: "same", name: "Same", soul: "same", command: "claude --model x", instructions: "", version: 1 },
  ],
  squads: [
    { id: "old", name: "Old local", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
    { id: "twin", name: "Twin", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
    { id: "mine", name: "Mine", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
  ],
});
const ctx = () => ({
  envIds: new Set(), home: "/home/me", supported: 1,
  localSouls: { engineer: soulHash(SOUL_ENG_LOCAL, ""), same: soulHash("# Soul: Same (s)\nSame.\n", "") },
  localSoulTexts: { engineer: SOUL_ENG_LOCAL, same: "# Soul: Same (s)\nSame.\n" },
});
const fetched = (files, over = {}) => ({ state: "fresh", commit: C1, fetchedAt: Date.now() - 3 * 60000, lastTry: Date.now() - 3 * 60000, error: null, message: "", files, count: { agents: 4, squads: 3 }, url: "https://github.com/acme/factory", ...over });

let host, sets, opened, closed, current, calls, writes, removed, restores;
const S = IO.factoryServices;
beforeEach(() => {
  sets = []; removed = []; restores = []; opened = []; closed = 0; calls = { refresh: [], read: 0 }; writes = [];
  current = fetched(tree());
  const state = new Proxy({ "drover.agents": localCfg(), "drover.projects": [], "drover.runs": [] }, { set(o, k, v) { sets.push(k); o[k] = v; return true; } });
  host = globalThis.__host = { props: {}, state, notified: [], closeCalls: [], home: "/h", appHome: "/app", terminals: [], execCalls: [], closeOverlay() { closed++; }, openOverlay: (o) => opened.push(o), readTextFile: async () => null, exec: async (...a) => { host.execCalls.push(a); return { code: 0, stdout: "" }; }, hc: (...a) => { host.hcCalls = [...(host.hcCalls ?? []), a]; } };
  S.url = () => URL1;
  S.refresh = async (_p, o) => { calls.refresh.push(o); return current; };
  S.read = async () => { calls.read++; return current; };
  S.facts = async () => withWrites(ctx());
  S.writeSouls = async (souls) => { writes.push(souls); return { created: souls.map((x) => x.name), ...(souls.some((x) => x.replace) ? { replaced: souls.filter((x) => x.replace).map((x) => ({ name: x.name, previous: x.expected, text: x.text })) } : {}) }; };
  S.restoreSouls = async (rep) => { restores.push(rep); return { restored: rep.map((x) => x.name), left: [], message: `Put back the previous text of ${rep.map((x) => `${x.name}.md`).join(", ")}.` }; };
  S.autoAt = 0;
});

// what the real facts read would show once the stubbed writer has put its souls down
const withWrites = (c) => { for (const w of writes.flat()) { c.localSoulTexts[w.name] = w.text; if (w.name !== "_herd") c.localSouls[w.name] = soulHash(w.text, c.localSoulTexts._herd ?? ""); } return c; };
const mount = async (props, ready) => {
  host.props = { overlay: "ov", ...props };
  const cx = { timer: { after() {}, every() {} }, notify() {}, stop_propagation() {}, spawn: (fn) => Promise.resolve().then(() => fn(cx)).catch((e) => { throw e; }) };
  const v = new Agents();
  v.init({}, cx);
  if (ready) await until(() => ready(v), "ready");
  return { v, cx };
};
const draw = (v, cx) => {
  globalThis.__rec = { ids: [], texts: [], inputs: [], textareas: [] };
  try { const root = v.render(cx); return { root: (v.dialog ? root : root)[NODE], rec: globalThis.__rec }; } finally { globalThis.__rec = undefined; }
};
const findNode = (n, id) => (n.id === id ? n : n.kids.map((k) => findNode(k, id)).find(Boolean));
const click = (root, id, cx) => { const n = findNode(root, id); assert.ok(n, `no element ${id}`); const f = n.args.on_click?.[0]; assert.equal(typeof f, "function", `${id} has no click handler`); return f({}, cx); };
const dialog = async (props = { factoryImport: true }) => mount(props, (v) => v.dialog?.phase === "ready" || v.dialog?.phase === "error");
const text = (rec) => rec.texts.join("\n");

// ---- FactoryImport: the four states, the wording, the full commands

test("dialog: new, update available, up to date and blocked are told apart in plain words, one row per agent", async () => {
  const files = tree();
  files["agents/leak.md"] = `---\nschema_version: 1\nid: "leak"\nname: "Leak"\nrole: "Leaky"\ncommand: "claude --token ${GHP}"\nversion: 1\n---\n`;
  current = fetched(files, { count: { agents: 5, squads: 3 } });
  const { v, cx } = await dialog();
  const { root, rec } = draw(v, cx);
  const t = text(rec);
  for (const id of ["row-agent:analyst", "row-agent:engineer", "row-squad:old", "row-agent:leak", "row-rules:_herd"]) assert.ok(findNode(root, id), `${id} is a row`);
  assert.equal(findNode(root, "row-soul:analyst"), undefined, "no separate soul rows");
  assert.match(t, /New agent/);
  assert.match(t, /Update available/);
  assert.match(t, /Blocked/);
  assert.match(t, /Shared rules/);
  assert.match(t, /up to date/);
  assert.match(t, /Looks like a secret in command/);
  assert.ok(!t.includes(GHP), "the secret value is never drawn");
});

test("dialog: the title, one header line and one safety line; the full commit only in Details", async () => {
  const { v, cx } = await dialog();
  let { root, rec } = draw(v, cx);
  let t = text(rec);
  assert.ok(t.includes("Import from factory"));
  assert.ok(t.includes(`github.com/acme/factory/factory @ ${C1.slice(0, 7)}`));
  assert.ok(t.includes(v.dialog.view.safety));
  assert.ok(t.includes("untrusted text"));
  assert.ok(!t.includes(C1), "the full commit is in Details");
  assert.ok(!/Same as drover agents import/.test(t));
  click(root, "details-source", cx);
  ({ rec } = draw(v, cx)); t = text(rec);
  assert.ok(t.includes(C1));
});

test("dialog: a new agent shows its command on one line; Details (closed) hold the full command and both commands of a differing one", async () => {
  const { v, cx } = await dialog();
  let { root, rec } = draw(v, cx);
  assert.ok(!rec.texts.join("").includes(LONG), "the long command is not drawn while Details are closed");
  assert.ok(text(rec).includes("claude --model claude-sonnet-5-5"), "the one-line command of a new agent");
  assert.equal(findNode(root, "agent:long-cmd"), undefined);
  click(root, "details-agent:long", cx);
  click(root, "details-agent:engineer", cx);
  ({ root, rec } = draw(v, cx));
  assert.ok(rec.texts.join("").includes(LONG), "the long command is drawn whole in Details");
  const t = text(rec);
  assert.ok(t.includes("claude --model local"), "your command");
  assert.ok(t.includes("claude --model incoming"), "the incoming command");
  const box = findNode(root, "agent:long-cmd");
  assert.ok(box, "the command sits in a text box");
  assert.ok(box.calls.includes("overflow_y_scrollbar") && box.calls.includes("max_h"), "the box scrolls");
});

test("dialog: the Import button says what it will do and is enabled for a clean plan", async () => {
  const { v, cx } = await dialog();
  const { rec } = draw(v, cx);
  assert.ok(text(rec).includes(v.dialog.view.buttonLabel));
  assert.equal(v.dialog.view.buttonLabel, "Restore 1, add 3");
  assert.equal(v.dialog.view.canImport, true);
});

test("dialog: Import does nothing when the plan is blocked, invalid, offline or has nothing new", async () => {
  const cases = {
    blocked: () => { const f = tree(); f["agents/leak.md"] = `---\nschema_version: 1\nid: "leak"\nname: "Leak"\nrole: "r"\ncommand: "claude --t ${GHP}"\nversion: 1\n---\n`; current = fetched(f); },
    invalid: () => { const f = tree(); f["agents/analyst.md"] = "not a factory file"; current = fetched(f); },
    offline: () => { current = fetched(tree(), { state: "stale", error: "offline", message: "offline" }); },
  };
  for (const [name, setup] of Object.entries(cases)) {
    beforeEachReset();
    setup();
    const { v, cx } = await dialog();
    const { root, rec } = draw(v, cx);
    assert.equal(v.dialog.view.canImport, false, name);
    assert.ok(text(rec).includes(v.dialog.view.why), `${name}: the reason is shown`);
    await click(root, "import", cx);
    await drain();
    assert.deepEqual(sets, [], `${name}: nothing written`);
    assert.deepEqual(writes, [], `${name}: no soul written`);
  }
});
function beforeEachReset() { sets.length = 0; writes.length = 0; calls.refresh.length = 0; current = fetched(tree()); host.state["drover.agents"] = localCfg(); sets.length = 0; }

// ---- Cancel, Import, double click, refresh between preview and Import

test("dialog: Cancel closes and writes nothing", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  const before = JSON.stringify(host.state["drover.agents"]);
  await click(root, "cancel", cx);
  assert.equal(closed, 1);
  assert.deepEqual(sets, []);
  assert.deepEqual(writes, []);
  assert.equal(JSON.stringify(host.state["drover.agents"]), before);
});

test("dialog: Import writes the new items once; a double click does not duplicate", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  click(root, "import", cx);
  click(root, "import", cx);
  await until(() => sets.length > 0, "the config was saved");
  await drain();
  assert.deepEqual(sets, ["drover.agents"], "one write");
  const cfg = host.state["drover.agents"];
  assert.equal(cfg.agents.filter((a) => a.id === "analyst").length, 1);
  assert.equal(cfg.agents.find((a) => a.id === "analyst").origin.commit, C1);
  assert.equal(cfg.agents.find((a) => a.id === "engineer").command, "claude --model local", "yours is kept");
  assert.equal(writes.length, 1, "the souls are written once");
  assert.ok(writes[0].some((s) => s.name === "analyst"));
  assert.equal(cfg.agents.length, 4, "analyst and long are new");
  assert.equal(cfg.squads.length, 4, "the new squad team");
  assert.ok(text(draw(v, cx).rec).includes("Done: restored 1, added 3. Nothing was started."), "the result is told");
});

test("dialog: a refresh between the preview and Import refuses the click and previews again", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  const before = JSON.stringify(host.state["drover.agents"]);
  const changed = fcfg();
  changed.agents[0].command = "claude --model changed";
  current = fetched(tree(changed), { commit: C2 }); // the catalog was refreshed on disk
  click(root, "import", cx);
  await until(() => v.dialog.view?.commit === C2, "re-previewed on the new commit");
  await drain();
  assert.deepEqual(sets, [], "nothing written");
  assert.deepEqual(writes, []);
  assert.equal(JSON.stringify(host.state["drover.agents"]), before);
  const rec = draw(v, cx).rec;
  assert.match(text(rec), /changed since the preview/i);
  assert.ok(text(rec).includes(`@ ${C2.slice(0, 7)}`));
});

test("dialog: a change to your own herd between the preview and Import is also refused", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  host.state["drover.agents"] = { ...localCfg(), agents: [...localCfg().agents, { id: "extra", name: "Extra", command: "claude", instructions: "", version: 1 }] };
  sets.length = 0;
  click(root, "import", cx);
  await drain();
  assert.deepEqual(sets, []);
  assert.ok(!host.state["drover.agents"].agents.some((a) => a.id === "analyst"));
});

test("dialog: unticking a row changes the plan and the button label", async () => {
  const { v, cx } = await dialog();
  await click(draw(v, cx).root, "part-agent:long-add", cx);
  await until(() => v.dialog.view.buttonLabel === "Restore 1, add 2", "one fewer");
  assert.ok(text(draw(v, cx).rec).includes(v.dialog.view.buttonLabel));
});

// ---- Compare

test("Compare: read-only, local and incoming command, instructions, config and soul text, one Close button", async () => {
  const { v, cx } = await mount({ factoryCompare: "agent:engineer" }, (x) => x.dialog?.phase === "ready");
  const { root, rec } = draw(v, cx);
  const t = text(rec);
  for (const s of ["claude --model local", "claude --model incoming", "local extra", SOUL_ENG_LOCAL.trim().split("\n")[1], SOUL_ENG_IN.trim().split("\n")[1], "Your copy", "In the factory"]) assert.ok(t.includes(s), `shows ${s}`);
  assert.ok(findNode(root, "close"));
  assert.equal(rec.inputs.length + rec.textareas.length, 0, "no editable field");
  for (const id of ["import", "save", "apply", "overwrite", "copy"]) assert.equal(findNode(root, id), null ?? undefined, `${id} is not offered`);
  await click(root, "close", cx);
  assert.deepEqual(sets, []);
  assert.deepEqual(writes, []);
});

test("Compare: a row's Compare button opens it for that row", async () => {
  const { v, cx } = await dialog();
  await click(draw(v, cx).root, "compare-agent:engineer", cx);
  assert.deepEqual(opened.at(-1).props, { factoryCompare: "agent:engineer" });
  assert.equal(opened.at(-1).width, 860);
});

// ---- the factory bar on the Agents & Squads panel

const panel = async (ready) => { const m = await mount({}, ready); await drain(); return m; };

test("bar: no URL shows 'No factory set' with Change in Settings, no fetch", async () => {
  S.url = () => "";
  const { v, cx } = await panel();
  const { root, rec } = draw(v, cx);
  assert.ok(text(rec).includes("No factory set"));
  assert.ok(findNode(root, "factory-settings"));
  assert.equal(findNode(root, "factory-review"), undefined);
  assert.equal(calls.refresh.length, 0);
});

test("bar: a fresh catalog shows source, 'Fetched N min ago', counts, Refresh and Review import", async () => {
  const { v, cx } = await panel((x) => x.bar?.loaded);
  const { root, rec } = draw(v, cx);
  const t = text(rec);
  assert.ok(t.includes("github.com/acme/factory · main · /factory"));
  assert.ok(t.includes("Fetched 3 min ago"));
  assert.match(t, /3 squads, 4 agents · \d+ new, \d+ differs/);
  for (const id of ["factory-settings", "factory-refresh", "factory-review"]) assert.ok(findNode(root, id), id);
  assert.ok(!t.includes("offline"));
  await click(root, "factory-review", cx);
  assert.deepEqual(opened.at(-1).props, { factoryImport: true });
  assert.equal(opened.at(-1).height, 620);
});

test("bar: stale badge, Update available, refresh busy and an error each show", async () => {
  current = fetched(tree(), { state: "stale", error: "offline", message: "No connection", lastTry: Date.now() - 60000 });
  let m = await panel((x) => x.bar?.loaded);
  assert.match(text(draw(m.v, m.cx).rec), /Last checked \d\d:\d\d · offline/);

  host.state["drover.agents"] = { ...localCfg(), agents: [{ ...localCfg().agents[0], origin: { url: "https://github.com/acme/factory", commit: C2, version: 1 } }, localCfg().agents[1]] };
  current = fetched(tree());
  m = await panel((x) => x.bar?.loaded);
  assert.ok(text(draw(m.v, m.cx).rec).includes("Update available"));

  host.state["drover.agents"] = localCfg();
  let release;
  current = fetched(tree());
  S.refresh = (_p, o) => { calls.refresh.push(o); return new Promise((r) => { release = () => r(current); }); };
  S.autoAt = 0;
  m = await mount({});
  await until(() => m.v.bar?.busy, "busy");
  const busy = draw(m.v, m.cx);
  assert.ok(text(busy.rec).includes("Refreshing…"));
  release();
  await until(() => m.v.bar?.loaded, "loaded");

  S.autoAt = 0;
  S.refresh = async () => ({ state: "unavailable", error: "notfound", message: "Not found", url: "x" });
  m = await panel((x) => x.bar?.loaded);
  const err = draw(m.v, m.cx);
  assert.ok(text(err.rec).includes("Unavailable"));
  assert.ok(text(err.rec).includes("Not found"));
});

test("bar: Refresh calls the fetch with force: true; opening the panel refreshes at most once per 5 minutes", async () => {
  const a = await panel((x) => x.bar?.loaded);
  assert.deepEqual(calls.refresh, [{ force: false }]);
  await panel((x) => x.bar?.loaded);
  assert.equal(calls.refresh.length, 1, "a second open inside 5 minutes does not ask the network again");
  assert.ok(calls.read >= 1, "it shows the cache instead");
  await click(draw(a.v, a.cx).root, "factory-refresh", a.cx);
  await until(() => calls.refresh.length === 2, "forced refresh");
  assert.deepEqual(calls.refresh[1], { force: true });
});

test("bar: Refresh never changes an imported copy", async () => {
  host.state["drover.agents"] = { ...localCfg(), agents: [{ ...localCfg().agents[0], origin: { url: "https://github.com/acme/factory", commit: C1, version: 1 } }, localCfg().agents[1]] };
  sets.length = 0;
  const before = JSON.stringify(host.state["drover.agents"]);
  const a = await panel((x) => x.bar?.loaded);
  current = fetched(tree(), { commit: C2 });
  await click(draw(a.v, a.cx).root, "factory-refresh", a.cx);
  await until(() => calls.refresh.length === 2, "forced refresh");
  await drain();
  assert.equal(JSON.stringify(host.state["drover.agents"]), before);
  assert.deepEqual(sets, []);
});

test("squads status chips: Same, Differs · yours kept and Yours only show on the squad rows", async () => {
  const { v, cx } = await panel((x) => x.bar?.loaded);
  const t = text(draw(v, cx).rec);
  assert.ok(t.includes("Differs · yours kept"));
  assert.ok(t.includes("Yours only"));
  assert.ok(t.includes("Same"));
});

// ---- nothing starts an agent

test("no step starts an agent: no launch, no hc, no exec in the dialog, Compare or the bar", async () => {
  const d = await dialog();
  await click(draw(d.v, d.cx).root, "import", d.cx);
  await drain();
  await mount({ factoryCompare: "agent:engineer" }, (x) => x.dialog?.phase === "ready");
  const p = await panel((x) => x.bar?.loaded);
  await click(draw(p.v, p.cx).root, "factory-refresh", p.cx);
  await drain();
  assert.deepEqual(host.execCalls, []);
  assert.equal(host.hcCalls, undefined);
  assert.deepEqual(host.state["drover.runs"], []);
  const src = fs.readFileSync(new URL("../drover-agents/main.js", import.meta.url), "utf8");
  const mine = src.slice(src.indexOf("// ---- Factory import"), src.indexOf("export default class Agents"));
  assert.ok(mine.length > 1000, "the factory section was found");
  assert.ok(!/\blaunch\(|startFromSquads|\bhc\(|\bexec\(/.test(mine), "the factory UI never reaches a launch path");
});

// ---- review round 1 (job 3)

const pausedWrite = () => { let release; S.writeSouls = (souls) => new Promise((r) => { writes.push(souls); release = () => r({ created: souls.map((x) => x.name) }); }); return () => release(); };
const refused = async (v, cx, root) => { await click(root, "import", cx); };

const RET = (n) => `Import did not finish. ${n} new soul files were saved; no agents or squads were added. Review the retained files before retrying.`;
const settled = async (v) => { await until(() => !v.dialog.busy, "idle"); await drain(); };

test("R1-3: a refresh A to B while the souls are being written refuses the import, keeps the new files, says so, and previews B", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  const release = pausedWrite();
  click(root, "import", cx);
  await until(() => writes.length === 1, "souls writing");
  const changed = fcfg(); changed.agents[0].command = "claude --model changed";
  current = fetched(tree(changed), { commit: C2 });
  release();
  await until(() => v.dialog.view?.commit === C2, "re-previewed on B");
  await settled(v);
  assert.deepEqual(sets, [], "nothing imported");
  assert.deepEqual(removed, [], "nothing is deleted");
  assert.ok(text(draw(v, cx).rec).includes(RET(writes[0].length)));
});

test("R1-3: the catalog turning stale during the write window refuses the import", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  const release = pausedWrite();
  click(root, "import", cx);
  await until(() => writes.length === 1, "souls writing");
  current = fetched(tree(), { state: "stale", error: "offline", message: "No connection" });
  release();
  await settled(v);
  assert.deepEqual(sets, []);
  assert.equal(v.dialog.view?.canImport, false);
  assert.ok(text(draw(v, cx).rec).includes(RET(writes[0].length)));
});

test("R1-3: a local soul edited during the write window refuses the import", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  const release = pausedWrite();
  click(root, "import", cx);
  await until(() => writes.length === 1, "souls writing");
  S.facts = async () => { const c = withWrites(ctx()); c.localSoulTexts.engineer += "edited meanwhile\n"; return c; };
  release();
  await settled(v);
  assert.deepEqual(sets, []);
  assert.deepEqual(removed, []);
});

test("R1-3/5: your herd changing after the souls were written refuses and keeps the files, truthfully", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  const release = pausedWrite();
  click(root, "import", cx);
  await until(() => writes.length === 1, "souls writing");
  host.state["drover.agents"] = { ...localCfg(), agents: [...localCfg().agents, { id: "extra", name: "Extra", command: "claude", instructions: "", version: 1 }] };
  sets.length = 0;
  release();
  await settled(v);
  assert.deepEqual(sets, []);
  const t = text(draw(v, cx).rec);
  assert.ok(t.includes(RET(writes[0].length)));
  assert.ok(!/nothing was changed|were removed|nothing was imported/i.test(t));
});

test("R1-5: a failed soul write is reported as the writer reports it; nothing is imported", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  S.writeSouls = async () => ({ error: "Could not write the souls (ENOSPC).", retained: 0 });
  click(root, "import", cx);
  await until(() => text(draw(v, cx).rec).includes("ENOSPC"), "error shown");
  assert.deepEqual(sets, []);
  assert.ok(!/soul files were saved/.test(text(draw(v, cx).rec)));
});

test("R1-5: files left behind by a failed write are reported with the exact message", async () => {
  const { v, cx } = await dialog();
  const { root } = draw(v, cx);
  S.writeSouls = async () => ({ error: "x", retained: 2 });
  click(root, "import", cx);
  await until(() => text(draw(v, cx).rec).includes("Import did not finish."), "message");
  assert.ok(text(draw(v, cx).rec).includes(RET(2)));
  assert.deepEqual(sets, []);
});

test("R1-2 (UI): a new squad lists the new agents it brings; their ticks are locked, with the reason", async () => {
  const c = fcfg();
  c.squads.push({ id: "crew", name: "Crew", leader: "long", members: [{ agent: "long", role: "Lead" }], version: 1 });
  current = fetched(tree(c));
  const { v, cx } = await dialog();
  await click(draw(v, cx).root, "part-agent:long-add", cx); // unticking is a no-op while the squad needs it
  await drain();
  const { root, rec } = draw(v, cx);
  const t = text(rec);
  assert.ok(t.includes("New agent long and its instructions"), "the squad says what comes along");
  assert.ok(t.includes("brought by squad crew"), "the agent's tick says why it is locked");
  assert.equal(v.dialog.view.rows.find((r) => r.key === "agent:long").parts[0].checked, true);
  assert.ok(findNode(root, "row-agent:long"));
});

test("R1: the dialog line carries the time the catalog was last checked when it is offline", async () => {
  current = fetched(tree(), { state: "stale", error: "offline", message: "No connection", lastTry: Date.now() - 60000 });
  const { v, cx } = await dialog();
  assert.match(text(draw(v, cx).rec), /Last checked \d\d:\d\d · offline/);
});

test("bar: setting a factory URL while Squads is open reloads the bar immediately, even with nothing new to import", async () => {
  let activeUrl = "";
  S.url = () => activeUrl;
  const full = fcfg();
  host.state["drover.agents"] = {
    agents: full.agents.map((a) => ({ ...a, instructions: "" })),
    squads: full.squads.map((s) => ({ ...s })),
  };
  const allSouls = { analyst: "# Soul: Analyst (a)\nCareful.\n", engineer: SOUL_ENG_IN, same: "# Soul: Same (s)\nSame.\n", _herd: "# Herd\n" };
  S.facts = async () => ({
    envIds: new Set(), home: "/home/me", supported: 1,
    localSouls: Object.fromEntries(Object.entries(allSouls).filter(([k]) => k !== "_herd").map(([k, v]) => [k, soulHash(v, allSouls._herd)])),
    localSoulTexts: allSouls,
  });
  const { v, cx } = await panel((x) => x.bar?.loaded);
  assert.ok(text(draw(v, cx).rec).includes("No factory set"));

  activeUrl = URL1;
  draw(v, cx);
  await until(() => v.bar?.loaded && !v.bar?.none && !v.bar?.busy, "bar reloaded after factory_url set");
  const { root, rec } = draw(v, cx);
  const t = text(rec);
  assert.ok(!t.includes("No factory set"), "no longer says No factory set");
  assert.ok(t.includes("github.com/acme/factory · main · /factory"), t);
  assert.ok(t.includes("0 new"), `shows 0 new when nothing to import: ${t}`);
  assert.ok(findNode(root, "factory-refresh"));
  assert.ok(findNode(root, "factory-review"));
});

test("bar: switching or clearing the factory URL while Squads is open updates the bar and drops stale in-flight loads", async () => {
  const URL2 = "https://github.com/acme/other/tree/main/factory";
  let activeUrl = URL1;
  S.url = () => activeUrl;
  let releaseFirst;
  S.refresh = (p, o) => {
    calls.refresh.push({ repo: p.repo, ...o });
    if (p.repo === "acme/factory") return new Promise((r) => { releaseFirst = () => r(fetched(tree(), { url: "https://github.com/acme/factory" })); });
    return Promise.resolve(fetched(tree(), { url: "https://github.com/acme/other" }));
  };
  S.read = async (p) => fetched(tree(), { url: `https://github.com/${p.repo}` });

  const { v, cx } = await mount({});
  await until(() => v.bar?.busy && v.bar?.url === URL1, "first URL load in flight");

  activeUrl = URL2;
  draw(v, cx);
  await until(() => v.bar?.loaded && !v.bar?.busy && v.bar?.url === URL2, "second URL loaded");
  releaseFirst();
  await drain();
  assert.ok(text(draw(v, cx).rec).includes("github.com/acme/other · main · /factory"), "stale first load did not overwrite second URL");

  activeUrl = "";
  const cleared = draw(v, cx);
  assert.ok(text(cleared.rec).includes("No factory set"), "clearing URL resets bar to No factory set");
  assert.equal(findNode(cleared.root, "factory-review"), undefined);
});

test("bar: Change in Settings opens drover-config directly on the Squads & factory tab", async () => {
  S.url = () => "";
  const { v, cx } = await panel((x) => x.bar?.loaded);
  click(draw(v, cx).root, "factory-settings", cx);
  const o = opened.at(-1);
  assert.equal(o.mod, "drover-config");
  assert.deepEqual(o.props, { tab: "@factory" });
});

test("dialog: Update on a differing agent replaces its command and instructions from factory while keeping local extra instructions, even with 0 new items", async () => {
  const full = fcfg();
  host.state["drover.agents"] = {
    agents: full.agents.map((a) => (a.id === "engineer" ? { ...a, command: "claude --model local", instructions: "local extra" } : { ...a, instructions: "" })),
    squads: full.squads.map((s) => ({ ...s })),
  };
  const allSouls = { analyst: "# Soul: Analyst (a)\nCareful.\n", engineer: SOUL_ENG_LOCAL, same: "# Soul: Same (s)\nSame.\n", _herd: "# Herd\n" };
  S.facts = async () => withWrites({
    envIds: new Set(), home: "/home/me", supported: 1,
    localSouls: Object.fromEntries(Object.entries(allSouls).filter(([k]) => k !== "_herd").map(([k, val]) => [k, soulHash(val, allSouls._herd)])),
    localSoulTexts: { ...allSouls },
  });
  const { v, cx } = await dialog();
  const initial = draw(v, cx);
  assert.equal(v.dialog.view.canImport, false, "nothing ticked yet");
  assert.match(text(initial.rec), /Nothing is ticked/, "the reason sits in the footer");
  assert.ok(findNode(initial.root, "update-all"));

  click(initial.root, "part-agent:engineer-update", cx);
  await until(() => v.dialog.view?.canImport === true, "engineer ticked for update");
  const armed = draw(v, cx);
  const t = text(armed.rec);
  assert.ok(t.includes("Update command and instructions"));
  assert.ok(t.includes("Replaces your edits to engineer.md"));
  assert.ok(t.includes("Update 1"));

  sets.length = 0;
  click(armed.root, "import", cx);
  await until(() => sets.length > 0, "updated agent saved");
  await drain();
  const saved = host.state["drover.agents"].agents.find((a) => a.id === "engineer");
  assert.equal(saved.command, "claude --model incoming");
  assert.equal(saved.instructions, "local extra");
  assert.equal(saved.version, 2);
  assert.deepEqual(writes.at(-1), [{ name: "engineer", text: SOUL_ENG_IN, replace: true, expected: SOUL_ENG_LOCAL }]);
  assert.ok(text(draw(v, cx).rec).includes("Done: updated 1. Nothing was started."));
});

test("dialog: Update all ticks every update and enforces the env confirmation, shown in the footer, before confirming", async () => {
  const full = fcfg();
  host.state["drover.agents"] = {
    agents: full.agents.map((a) => (a.id === "engineer"
      ? { ...a, command: "claude --model local-eng", instructions: "keep eng", envLog: ["2026-12-01 set TOKEN"] }
      : a.id === "same" ? { ...a, command: "claude --model local-same", instructions: "" } : { ...a, instructions: "" })),
    squads: full.squads.map((s) => ({ ...s })),
  };
  const allSouls = { analyst: "# Soul: Analyst (a)\nCareful.\n", engineer: SOUL_ENG_IN, same: "# Soul: Same (s)\nSame.\n", _herd: "# Herd\n" };
  S.facts = async () => ({
    envIds: new Set(["engineer"]), home: "/home/me", supported: 1,
    localSouls: Object.fromEntries(Object.entries(allSouls).filter(([k]) => k !== "_herd").map(([k, val]) => [k, soulHash(val, allSouls._herd)])),
    localSoulTexts: allSouls,
  });
  const { v, cx } = await dialog();
  click(draw(v, cx).root, "update-all", cx);
  await until(() => v.dialog.view?.rows.filter((r) => r.parts.some((p) => p.id === "update" && p.checked)).length === 2, "both differing agents ticked");
  assert.equal(v.dialog.view.canImport, false, "held until engineer env ack is ticked");
  sets.length = 0;
  const heldDraw = draw(v, cx);
  assert.match(text(heldDraw.rec), /Tick the confirmation above for Engineer/, "the reason is in the footer");
  assert.ok(findNode(findNode(heldDraw.root, "import-confirmations"), "ack-env-agent:engineer"), "the confirmation is in the fixed footer area");
  assert.equal(findNode(findNode(heldDraw.root, "row-agent:engineer"), "ack-env-agent:engineer"), undefined, "and not repeated in the row");
  assert.ok(draw(v, cx).rec.texts.some((x) => /^☐ Engineer: keep TOKEN with the new command$/.test(x)), "it names the agent");
  click(heldDraw.root, "import", cx);
  await drain();
  assert.deepEqual(sets, [], "cannot confirm while env ack is missing");

  assert.ok(v.dialog.view.footer.confirmations.every((c) => !c.checked), "Update all never ticks a confirmation");
  click(heldDraw.root, "ack-env-agent:engineer", cx);
  await until(() => v.dialog.view?.canImport === true, "env ack ticked");
  click(draw(v, cx).root, "import", cx);
  await until(() => sets.length > 0, "both updated agents saved");
  await drain();
  const eng = host.state["drover.agents"].agents.find((a) => a.id === "engineer");
  const same = host.state["drover.agents"].agents.find((a) => a.id === "same");
  assert.equal(eng.command, "claude --model incoming");
  assert.equal(eng.instructions, "keep eng");
  assert.deepEqual(eng.envLog, ["2026-12-01 set TOKEN"]);
  assert.equal(same.command, "claude --model x");
});

// ---- T-MY0X5FGK5CQ: no dead end, and a replace that cannot be completed is put back

test("dialog: whatever is ticked, a disabled Import always has its reason in the footer, next to the button", async () => {
  const { v, cx } = await dialog();
  const ids = ["part-rules:_herd-restore", "part-agent:analyst-add", "part-agent:long-add", "part-squad:team-add", "part-agent:engineer-update", "update-all"];
  for (let i = 0; i < 12; i++) {
    const { root, rec } = draw(v, cx);
    const view = v.dialog.view;
    if (!view.canImport) {
      assert.ok(view.footer.reason, "a reason");
      assert.ok(findNode(root, "import-why"), "in the fixed footer");
      assert.ok(text(rec).includes(view.footer.reason), "drawn");
    }
    const n = findNode(root, ids[i % ids.length]);
    if (n) { await click(root, ids[i % ids.length], cx); await until(() => !v.dialog.busy, "idle"); }
  }
  const last = draw(v, cx);
  assert.ok(v.dialog.view.canImport || text(last.rec).includes(v.dialog.view.footer.reason));
});

const replaceWrite = () => { S.writeSouls = async (souls) => { writes.push(souls); return { created: souls.map((x) => x.name), replaced: souls.filter((x) => x.replace).map((x) => ({ name: x.name, previous: x.expected, text: x.text })) }; }; };

test("dialog: a failure after a replace puts the previous text back, and says so", async () => {
  const { v, cx } = await dialog();
  click(draw(v, cx).root, "part-agent:engineer-update", cx);
  await until(() => v.dialog.view?.parts !== undefined || v.dialog.view?.rows.some((r) => r.key === "agent:engineer" && r.parts.some((p) => p.id === "update" && p.checked)), "ticked");
  replaceWrite();
  const real = S.writeSouls;
  S.writeSouls = async (souls) => { const r = await real(souls); current = fetched(tree(), { commit: C2 }); return r; }; // the catalog moves while the files are written
  click(draw(v, cx).root, "import", cx);
  await until(() => restores.length === 1, "restore called");
  await until(() => !v.dialog.busy, "idle");
  assert.deepEqual(restores[0], [{ name: "engineer", previous: SOUL_ENG_LOCAL, text: SOUL_ENG_IN }]);
  assert.deepEqual(sets, [], "nothing imported");
  const t = text(draw(v, cx).rec);
  assert.ok(t.includes("Put back the previous text of engineer.md."), t);
});

test("dialog: a replaced file that changed since is left alone and named in the message", async () => {
  S.restoreSouls = async (rep) => { restores.push(rep); return { restored: [], left: rep.map((x) => x.name), message: `${rep.map((x) => `${x.name}.md`).join(", ")} was left as it is (it changed since the import wrote it, or could not be written): check it.` }; };
  const { v, cx } = await dialog();
  click(draw(v, cx).root, "part-agent:engineer-update", cx);
  await until(() => v.dialog.view?.rows.some((r) => r.key === "agent:engineer" && r.parts.some((p) => p.id === "update" && p.checked)), "ticked");
  replaceWrite();
  const real = S.writeSouls;
  S.writeSouls = async (souls) => { const r = await real(souls); current = fetched(tree(), { commit: C2 }); return r; };
  click(draw(v, cx).root, "import", cx);
  await until(() => restores.length === 1, "restore called");
  await until(() => !v.dialog.busy, "idle");
  assert.deepEqual(sets, []);
  assert.match(text(draw(v, cx).rec), /engineer\.md was left as it is/);
});

test("dialog: a file edited after the preview is not replaced: the click is refused and the new plan is shown", async () => {
  const { v, cx } = await dialog();
  click(draw(v, cx).root, "part-agent:engineer-update", cx);
  await until(() => v.dialog.view?.rows.some((r) => r.key === "agent:engineer" && r.parts.some((p) => p.id === "update" && p.checked)), "ticked");
  S.writeSouls = async (souls) => { writes.push(souls); return { error: "engineer.md changed since the preview, so it was not replaced. Review the new plan.", retained: 0, stale: true }; };
  click(draw(v, cx).root, "import", cx);
  await until(() => !v.dialog.busy && writes.length === 1, "refused");
  await drain();
  assert.deepEqual(sets, []);
  assert.deepEqual(restores, []);
  assert.match(text(draw(v, cx).rec), /changed since the preview/i);
});

test("Compare: the Shared rules row shows your rules and the factory's, read-only", async () => {
  S.facts = async () => { const c = withWrites(ctx()); c.localSoulTexts._herd = "# My own rules\n"; return c; };
  const { v, cx } = await mount({ factoryCompare: "rules:_herd" }, (x) => x.dialog?.phase === "ready");
  const { root, rec } = draw(v, cx);
  const t = text(rec);
  for (const s of ["My own rules", "# Herd", "Shared rules", "Your copy", "In the factory"]) assert.ok(t.includes(s), `shows ${s}`);
  assert.equal(rec.inputs.length + rec.textareas.length, 0);
  assert.ok(findNode(root, "close"));
});

test("Details of a new agent whose instructions file exists locally show the file in use and, apart, the factory's text", async () => {
  S.facts = async () => { const c = withWrites(ctx()); c.localSoulTexts.analyst = "# Soul: Analyst\nMY LOCAL ANALYST.\n"; c.localSouls.analyst = soulHash(c.localSoulTexts.analyst, ""); return c; };
  const { v, cx } = await dialog();
  click(draw(v, cx).root, "details-agent:analyst", cx);
  const t = text(draw(v, cx).rec);
  assert.ok(t.includes("MY LOCAL ANALYST."), "the file that will run");
  assert.ok(t.includes("Careful."), "the factory's text");
  assert.match(t, /Instructions in use \(analyst\.md; yours\)/);
  assert.match(t, /In the factory \(not used; untrusted text\)/);
});

test("a late host refusal shows the new plan and keeps the restored-file message", async () => {
  const { v, cx } = await dialog();
  S.writeSouls = async () => ({ error: "engineer.md changed since the preview, so it was not replaced. Review the new plan. Put back the previous text of helper.md.", retained: 0, restored: ["helper"], left: [], stale: true });
  let loads = 0; const f = S.facts; S.facts = async (...a) => { loads++; return f(...a); };
  await click(draw(v, cx).root, "import", cx);
  await until(() => !v.dialog.busy, "idle");
  assert.ok(loads >= 1, "the plan was loaded again");
  assert.deepEqual(sets, [], "nothing imported");
  const t = text(draw(v, cx).rec);
  assert.ok(t.includes("Put back the previous text of helper.md."), t);
  assert.ok(v.dialog.view, "the new plan is shown");
});
