// S9 (T-MXI218ZUUBJ): the Runs screen's actions. The view model has its own tests (_lib/runsview.test.js); this file checks that the screen wires them:
// the worktree path only behind Copy path, "+N more", Stop needs a second click, the ended search.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const H = globalThis.__host = { props: {}, state: {}, notified: [], agents: [], terminals: [] };
const { default: Runs } = await import("../drover-runs/main.js");
const CFG = await import("../_lib/config.js");
CFG.setSettings("drover-runs", {});
const clip = [];
const cx = { notify() {}, spawn() {}, write_to_clipboard: (x) => clip.push(x), timer: { every() {} } };
const NOW = Date.now(), MIN = 60000;
const walk = (n, out = []) => { out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
const nodeOf = (root, id) => walk(root[NODE]).find((n) => n.id === id);
const draw = (v) => { v.cache.refresh(); globalThis.__rec = { ids: [], texts: [] }; try { const root = v.render(cx); return { root, ids: [...globalThis.__rec.ids], texts: [...globalThis.__rec.texts] }; } finally { globalThis.__rec = undefined; } };
const click = (v, id) => { const n = nodeOf(draw(v).root, id); assert.ok(n, `${id} is drawn`); n.args.on_click[0]({}, cx); };
const WT = "/wt/repo/feat-secret-path";
// status: what the live agent list says for the leader (blocked | working | idle). m: an extra member with its own status.
const mk = (id, status, { wt = null, member = null, memberStatus = "idle", ended = false } = {}) => {
  const ts = [{ address: `t${id}`, name: `Lead${id}`, role: "leader", agent: "claude", started: NOW - 20 * MIN }, ...(member ? [{ address: member, name: "Wrangler", role: "worker", agent: "claude", started: NOW - 20 * MIN }] : [])];
  if (!ended) { for (const t of ts) { H.terminals.push({ address: t.address }); H.agents.push({ address: t.address, status: t.address === `t${id}` ? status : memberStatus }); } }
  return { id: `R${id}`, task: `T-${id}`, project: "P", started: NOW - (20 - Number(id)) * MIN, ...(wt ? { worktree: { path: wt, branch: "feat/x" } } : {}), terminals: ts };
};
let v, runs, ranCommands;
const boot = (list, tasks = list.map((r) => ({ id: r.task, title: `card ${r.id}`, column: "doing", project: "P" }))) => {
  H.state["drover.runs"] = list; H.state["drover.tasks"] = tasks; H.state["drover.projects"] = [{ id: "P", name: "Alpha", repos: [], folders: [], branch: "main" }];
  v = new Runs(); v.init({}, cx); runs = list;
};
beforeEach(() => { H.state = {}; H.agents = []; H.terminals = []; clip.length = 0; ranCommands = []; H.run = (cmd, args) => ranCommands.push([cmd, args]); });

test("the worktree path is never drawn; Copy path puts it on the clipboard", () => {
  boot([mk("1", "working", { wt: WT })]);
  const closed = draw(v);
  assert.ok(!closed.texts.some((x) => x.includes("feat-secret-path")), "row: no path");
  v.open.add("R1");
  const open = draw(v);
  assert.ok(!open.texts.some((x) => x.includes("feat-secret-path")), "expanded: no path text either");
  click(v, "copy-R1");
  assert.deepEqual(clip, [WT]);
  assert.ok(draw(v).texts.includes("Copied"));
});

test("a run with no worktree has no Copy path", () => {
  boot([mk("1", "working")]);
  v.open.add("R1");
  assert.equal(nodeOf(draw(v).root, "copy-R1"), undefined);
});

test("a strip card has no Focus button; it keeps Open room and Stop, and its action row wraps so Stop is never cut", () => {
  const r = mk("1", "blocked", { member: "m1", memberStatus: "blocked" }); r.space = "sp-1";
  boot([r]);
  const o = draw(v);
  assert.ok(!o.ids.some((x) => /^focus-/.test(x)) && !o.texts.some((x) => x.startsWith("Focus ")));
  assert.ok(o.ids.includes("room-R1") && o.ids.includes("stop-R1"));
  assert.ok(nodeOf(o.root, "actions-R1").calls.includes("flex_wrap"), "the card action row wraps");
});

test("strip cap: 8 blocked runs show 6 cards and '+2 more'; the link shows all 8 and 'Show fewer' folds them back", () => {
  boot(Array.from({ length: 8 }, (_, i) => mk(String(i + 1), "blocked")));
  let o = draw(v);
  assert.equal(o.ids.filter((x) => /^title-/.test(x)).length, 6, "6 cards");
  assert.ok(o.texts.includes("+2 more"));
  assert.ok(o.ids.includes("row-R1") || o.ids.includes("row-R2") || o.ids.some((x) => /^row-/.test(x)), "the 2 left over lead the table");
  click(v, "strip-more");
  o = draw(v);
  assert.equal(o.ids.filter((x) => /^title-/.test(x)).length, 8);
  assert.ok(o.ids.includes("strip-less") && !o.texts.includes("+2 more"));
  click(v, "strip-less");
  assert.equal(draw(v).ids.filter((x) => /^title-/.test(x)).length, 6);
});

test("Stop: the first click arms it, the second kills every live member, nothing is killed before", () => {
  boot([mk("1", "blocked", { member: "m1" })]);
  click(v, "stop-R1");
  assert.deepEqual(ranCommands, []);
  assert.ok(draw(v).texts.includes("Click again to kill all"));
  click(v, "stop-R1");
  assert.deepEqual(ranCommands.map(([c, a]) => [c, a.terminal]).sort(), [["terminal.kill", "m1"], ["terminal.kill", "t1"]]);
});

test("a member row (behind the expand) focuses its terminal", () => {
  boot([mk("1", "working", { member: "m1" })]);
  click(v, "row-R1");
  click(v, "m-R1-m1");
  assert.deepEqual(ranCommands, [["agent.focus", { terminal: "m1" }]]);
});

test("a run with no task has no Task link; Open room only when the run has a space", () => {
  const r = mk("1", "working"); r.task = null;
  boot([r], []);
  v.open.add("R1");
  let o = draw(v);
  assert.ok(!o.ids.includes("task-R1") && !o.ids.includes("room-R1"));
  r.space = "sp-1"; r.task = "T-1";
  boot([r]);
  v.open.add("R1");
  o = draw(v);
  assert.ok(o.ids.includes("task-R1") && o.ids.includes("room-R1"));
});

test("Show ended: collapsed shows only the count; open shows the ended runs and the search narrows them", () => {
  const list = [mk("1", "working"), ...["2", "3", "4"].map((i) => ({ ...mk(i, "idle", { ended: true }), title: `old ${i === "3" ? "needle" : "hay"}` }))];
  boot(list, [{ id: "T-1", title: "live", column: "doing", project: "P" }]);
  let o = draw(v);
  assert.ok(o.texts.includes("Show ended (3)"));
  assert.ok(!o.ids.includes("forget-R2"));
  click(v, "ended");
  o = draw(v);
  assert.ok(o.texts.includes("Hide ended (3)") && o.ids.includes("forget-R2") && o.ids.includes("forget-R3") && o.ids.includes("forget-R4"));
  assert.ok(!o.ids.includes("stop-R2"), "an ended run has no Stop");
  v.query = "needle"; v.cache.refresh();
  o = draw(v);
  assert.ok(o.ids.includes("forget-R3") && !o.ids.includes("forget-R2") && !o.ids.includes("forget-R4"));
});

test("an empty world says so; only ended runs says 'No active runs.'", () => {
  boot([]);
  assert.ok(draw(v).texts.includes("No runs yet. Press ▶ on a task."));
  boot([mk("2", "idle", { ended: true })]);
  assert.ok(draw(v).texts.includes("No active runs."));
});

// Review s9-1: the hover belongs to the container that holds the row AND its action bar, so moving the pointer down to the bar keeps it.
test("hover: entering the row container shows the action bar; the bar stays while the pointer is inside the container; leaving hides it", () => {
  boot([mk("1", "working")]);
  assert.equal(nodeOf(draw(v).root, "stop-R1"), undefined, "no hover: no actions");
  const box = () => nodeOf(draw(v).root, "run-R1");
  assert.equal(nodeOf(draw(v).root, "row-R1").args.on_hover, undefined, "the 30px row itself does not clear the hover when the pointer leaves it downwards");
  box().args.on_hover[0](true, cx);
  assert.ok(nodeOf(draw(v).root, "stop-R1"), "entered: the bar is drawn");
  assert.ok(nodeOf(draw(v).root, "stop-R1"), "pointer on the bar is still inside the container: still drawn");
  box().args.on_hover[0](false, cx);
  assert.equal(nodeOf(draw(v).root, "stop-R1"), undefined, "left the container: hidden");
});

test("hover: leaving a row that is no longer the hovered one does not clear another row", () => {
  boot([mk("1", "working"), mk("2", "working")]);
  nodeOf(draw(v).root, "run-R1").args.on_hover[0](true, cx);
  nodeOf(draw(v).root, "run-R2").args.on_hover[0](true, cx);
  nodeOf(draw(v).root, "run-R1").args.on_hover[0](false, cx);
  assert.ok(nodeOf(draw(v).root, "stop-R2"));
});

// Review s9b-1: an open strip card drew a second action bar; every action id must appear exactly once, on a card, a table row and an ended row.
test("open card, open table row, open ended row: each action id is drawn exactly once", () => {
  const card = mk("1", "blocked", { wt: WT }); card.space = "sp-1";
  const row = mk("2", "working", { wt: WT }); row.space = "sp-2";
  const old = { ...mk("3", "idle", { wt: WT, ended: true }), space: "sp-3" };
  boot([card, row, old]);
  v.showEnded = true; v.cache.refresh();
  click(v, "title-R1"); click(v, "row-R2"); click(v, "row-R3");
  const o = draw(v);
  const count = (id) => o.ids.filter((x) => x === id).length;
  for (const n of ["1", "2"]) for (const p of ["room", "task", "copy", "stop", "actions"]) assert.equal(count(`${p}-R${n}`), 1, `${p}-R${n}`);
  for (const p of ["room", "task", "copy"]) assert.equal(count(`${p}-R3`), 1, `${p}-R3`);
  assert.equal(count("stop-R3"), 0, "an ended run has no Stop");
  assert.equal(new Set(o.ids.filter((x) => /^(room|task|copy|stop|actions)-/.test(x))).size, o.ids.filter((x) => /^(room|task|copy|stop|actions)-/.test(x)).length, "no duplicate action id anywhere");
  assert.ok(o.ids.includes("m-R1-t1") && o.ids.includes("m-R2-t2"), "the members are drawn");
});
