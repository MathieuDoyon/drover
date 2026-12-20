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

// FP4 (T-MXTPTG5M3YS, the Runs artboard): a Needs you card keeps only Open room; Stop, Task and Copy path are in the run's own table row (hover or click).
test("a Needs you card has no Focus button and only Open room; the run's row keeps Stop in an action bar that wraps so Stop is never cut", () => {
  const r = mk("1", "blocked", { member: "m1", memberStatus: "blocked" }); r.space = "sp-1";
  boot([r]);
  let o = draw(v);
  assert.ok(!o.ids.some((x) => /^focus-/.test(x)) && !o.texts.some((x) => x.startsWith("Focus ")));
  assert.ok(o.ids.includes("card-room-R1"), "the card has Open room");
  assert.ok(!o.ids.includes("stop-R1") && !o.ids.includes("task-R1") && !o.ids.includes("copy-R1"), "the card has no other action");
  assert.ok(o.ids.includes("row-R1"), "the needs-you run is in the table too");
  v.open.add("R1");
  o = draw(v);
  assert.ok(o.ids.includes("stop-R1"), "its row has Stop");
  assert.ok(nodeOf(o.root, "actions-R1").calls.includes("flex_wrap"), "the row action bar wraps");
  click(v, "card-room-R1");
  assert.deepEqual(ranCommands, [["space.select", { id: "sp-1" }]]);
});

test("strip cap: 8 blocked runs show 6 cards and '+2 more'; the link shows all 8 and 'Show fewer' folds them back", () => {
  boot(Array.from({ length: 8 }, (_, i) => mk(String(i + 1), "blocked")));
  let o = draw(v);
  assert.equal(o.ids.filter((x) => /^title-/.test(x)).length, 6, "6 cards");
  assert.ok(o.texts.includes("+2 more"));
  assert.equal(o.ids.filter((x) => /^row-/.test(x)).length, 8, "the table lists every run, the 2 left over too");
  click(v, "strip-more");
  o = draw(v);
  assert.equal(o.ids.filter((x) => /^title-/.test(x)).length, 8);
  assert.ok(o.ids.includes("strip-less") && !o.texts.includes("+2 more"));
  click(v, "strip-less");
  assert.equal(draw(v).ids.filter((x) => /^title-/.test(x)).length, 6);
});

test("Stop: the first click arms it, the second kills every live member, nothing is killed before", () => {
  boot([mk("1", "blocked", { member: "m1" })]);
  v.open.add("R1"); // Stop is in the run's row, not on the Needs you card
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

// FP4: ended runs are table rows; the Show chip picks active + ended today, active only, or active + all ended; the search narrows the ended rows.
test("Show chip: today and all list the ended runs, active only hides them; the search narrows the ended rows", () => {
  const list = [mk("1", "working"), ...["2", "3", "4"].map((i) => ({ ...mk(i, "idle", { ended: true }), title: `old ${i === "3" ? "needle" : "hay"}`, ended: NOW - MIN }))];
  boot(list, [{ id: "T-1", title: "live", column: "doing", project: "P" }]);
  let o = draw(v);
  assert.ok(o.texts.includes("Show: active + ended today ×"));
  assert.ok(o.ids.includes("row-R2") && o.ids.includes("row-R3") && o.ids.includes("row-R4"), "default: ended today are rows");
  click(v, "show-chip");
  o = draw(v);
  assert.ok(o.texts.includes("Show: active only ×") && o.ids.includes("row-R1") && !o.ids.includes("row-R2"), "active only");
  click(v, "show-chip");
  o = draw(v);
  assert.ok(o.texts.includes("Show: active + all ended") && o.ids.includes("row-R2"));
  v.query = "needle"; v.cache.refresh();
  o = draw(v);
  assert.ok(o.ids.includes("row-R3") && !o.ids.includes("row-R2") && !o.ids.includes("row-R4") && o.ids.includes("row-R1"), "search keeps live runs, narrows ended ones");
  v.open.add("R3");
  o = draw(v);
  assert.ok(o.ids.includes("forget-R3") && !o.ids.includes("stop-R3"), "an ended run has Forget, no Stop");
});

test("an empty world says so; runs all hidden by Show say so", () => {
  boot([]);
  assert.ok(draw(v).texts.includes("No runs yet. Press ▶ on a task."));
  boot([{ ...mk("2", "idle", { ended: true }), ended: NOW - 40 * 3600000, started: NOW - 41 * 3600000 }]);
  assert.ok(draw(v).texts.includes("No runs to show. Click the Show chip to see more."), "ended before today: hidden by the default mode");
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
  v.show = "all"; v.cache.refresh();
  click(v, "row-R1"); click(v, "row-R2"); click(v, "row-R3");
  const o = draw(v);
  const count = (id) => o.ids.filter((x) => x === id).length;
  for (const n of ["1", "2"]) for (const p of ["room", "task", "copy", "stop", "actions"]) assert.equal(count(`${p}-R${n}`), 1, `${p}-R${n}`);
  for (const p of ["room", "task", "copy"]) assert.equal(count(`${p}-R3`), 1, `${p}-R3`);
  assert.equal(count("stop-R3"), 0, "an ended run has no Stop");
  assert.equal(new Set(o.ids.filter((x) => /^(room|task|copy|stop|actions)-/.test(x))).size, o.ids.filter((x) => /^(room|task|copy|stop|actions)-/.test(x)).length, "no duplicate action id anywhere");
  assert.ok(o.ids.includes("m-R1-t1") && o.ids.includes("m-R2-t2"), "the members are drawn");
});

test("malformed run and task records in shared state do not crash Runs.init() or render(); valid runs still render", () => {
  const active = mk("1", "working");
  const ended = mk("2", "idle", { ended: true });
  H.state["drover.runs"] = [
    null,
    "corrupt",
    {},
    { id: "R-BAD-1", task: "T-1", project: "P", terminals: "not-an-array" },
    { id: "R-BAD-2", task: "T-BAD", project: "P", name: { bad: true }, title: 42, worktree: "not-an-object", terminals: [null, { address: "t-dead" }] },
    active,
    ended,
  ];
  H.state["drover.tasks"] = [
    null,
    {},
    { id: "T-BAD", title: { weird: 1 }, column: 123 },
    { id: "T-1", title: "Valid active task", column: "doing", project: "P" },
    { id: "T-2", title: "Valid ended task", column: "review", project: "P" },
  ];
  H.state["drover.projects"] = [null, { id: "P", name: "Alpha", repos: [], folders: [], branch: "main" }];
  assert.doesNotThrow(() => { v = new Runs(); v.init({}, cx); });
  v.show = "all";
  let o;
  assert.doesNotThrow(() => { o = draw(v); });
  assert.ok(o.ids.includes("row-R1"), "valid active run renders");
  assert.ok(o.ids.includes("row-R2"), "valid ended run renders");
  assert.ok(o.texts.includes("Valid active task"), "valid active task title renders");
  assert.ok(o.texts.includes("Valid ended task"), "valid ended task title renders");
});
