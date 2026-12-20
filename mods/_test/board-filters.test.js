// FP3 (T-MXTPTFSRW9Q): the Work board keeps its last filters across a window reopen, says so with a banner and a Reset, and shows Done as a link, not a column.
// A "reopen" is a fresh Board over the same shared state (shared.json outlives the window).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";
import { add, FILTERS_KEY, savedFilters, restoredLabel } from "../_lib/store.js";

register("./hooks.js", import.meta.url);
const seed = () => {
  let tasks = [];
  const mk = (title, patch) => { const r = add(tasks, { title, ...patch }, 1); tasks = r.tasks.map((t) => (t.id === r.task.id ? { ...t, ...patch } : t)); };
  mk("done A", { column: "done" });
  mk("done B", { column: "done" });
  mk("urgent", { column: "todo", priority: "P0" });
  mk("calm", { column: "doing", priority: "P3" });
  return tasks;
};
globalThis.__host = { props: {}, state: {}, notified: [], agents: [] };
const { default: Board } = await import("../drover-board/main.js");
const CFG = await import("../_lib/config.js");
CFG.setSettings("drover-board", {});

const cx = { notify() {}, stop_propagation() {}, spawn() {}, focus_handle: () => ({ focus() {} }), timer: { after() {} } };
const open = () => { const b = new Board(); b.init({}, cx); return b; };
const render = (b) => { globalThis.__rec = { ids: [], texts: [] }; const root = b.render(cx); const r = { ...globalThis.__rec, root }; globalThis.__rec = null; return r; };
beforeEach(() => { globalThis.__host.state = { "drover.tasks": seed(), "drover.projects": [] }; });

test("a fresh board with nothing saved shows no banner and no saved key", () => {
  const r = render(open());
  assert.ok(!r.ids.includes("restored-banner"));
  assert.equal(globalThis.__host.state[FILTERS_KEY], undefined);
});

test("filters persist in shared state and a reopened board restores them with the banner", () => {
  const b = open();
  b.setFilters({ priority: ["P0"] }, cx);
  assert.deepEqual(globalThis.__host.state[FILTERS_KEY].filters, { priority: ["P0"] });
  const again = open(); // window closed and reopened
  assert.deepEqual(again.filters, { priority: ["P0"] });
  assert.deepEqual(again.allColumns().flatMap((c) => c.cards.map((x) => x.title)), ["urgent"]);
  const r = render(again);
  assert.ok(r.ids.includes("restored-banner") && r.ids.includes("restored-reset"));
  assert.ok(r.texts.some((t) => /^Last filters restored \(\w{3} \d{1,2}, \d\d:\d\d\)$/.test(t)), r.texts.join("|"));
});

test("no banner in the session that set the filters, only after a restore", () => {
  const b = open();
  b.setFilters({ priority: ["P0"] }, cx);
  assert.ok(!render(b).ids.includes("restored-banner"));
});

test("a saved empty filter set restores nothing and shows no banner", () => {
  globalThis.__host.state[FILTERS_KEY] = { filters: {}, at: Date.now() };
  const b = open();
  assert.deepEqual(b.filters, {});
  assert.ok(!render(b).ids.includes("restored-banner"));
});

test("a garbled saved record restores nothing", () => {
  for (const bad of ["x", 7, [], { filters: "p0" }, { filters: { nope: ["a"] } }, { filters: { priority: [1, null] }, at: "z" }]) {
    globalThis.__host.state[FILTERS_KEY] = bad;
    assert.deepEqual(open().filters, {}, JSON.stringify(bad));
  }
});

test("Reset clears the filters, the banner and the saved key", () => {
  globalThis.__host.state[FILTERS_KEY] = { filters: { priority: ["P0"] }, at: 1 };
  const b = open();
  assert.ok(render(b).ids.includes("restored-banner"));
  b.resetFilters(cx);
  assert.deepEqual(b.filters, {});
  assert.ok(!render(b).ids.includes("restored-banner"));
  assert.equal(globalThis.__host.state[FILTERS_KEY], undefined);
  assert.deepEqual(open().filters, {}); // and a later reopen stays clear
});

test("Clear filters (menu and chips) also clears the saved key", () => {
  const b = open();
  b.setFilters({ priority: ["P0"] }, cx);
  b.setFilters({}, cx);
  assert.equal(globalThis.__host.state[FILTERS_KEY], undefined);
});

test("Done is a real column alongside the others, and dragging a card onto or out of col-done moves it", () => {
  const b = open();
  assert.deepEqual(b.columns().map((c) => c.id), ["backlog", "todo", "doing", "review", "blocked", "done"]);
  const r = render(b);
  for (const id of ["backlog", "todo", "doing", "review", "blocked", "done"]) assert.ok(r.ids.includes(`col-${id}`), `col-${id}`);
  assert.ok(!r.ids.includes("done-link"), "obsolete done-link is removed");
  const walk = (n, out = []) => { if (!n) return out; out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
  const nodes = walk(r.root[NODE]);
  const todoCard = b.columns().find((c) => c.id === "todo").cards[0];
  const cardNode = nodes.find((n) => n.id === `card-${todoCard.id}`);
  const doneDrop = nodes.find((n) => n.id === "cards-done");
  assert.ok(cardNode && doneDrop, "card and cards-done drop zone rendered");
  cardNode.args["on_mouse_down:left"][1]({}, cx);
  doneDrop.args["on_mouse_up:left"][1]({}, cx);
  assert.equal(globalThis.__host.state["drover.tasks"].find((x) => x.id === todoCard.id).column, "done", "drag into Done moves card to done");
  const r2 = render(b);
  const nodes2 = walk(r2.root[NODE]);
  const movedNode = nodes2.find((n) => n.id === `card-${todoCard.id}`);
  const doingDrop = nodes2.find((n) => n.id === "cards-doing");
  movedNode.args["on_mouse_down:left"][1]({}, cx);
  doingDrop.args["on_mouse_up:left"][1]({}, cx);
  assert.equal(globalThis.__host.state["drover.tasks"].find((x) => x.id === todoCard.id).column, "doing", "drag out of Done moves card to doing");
});

test("savedFilters and restoredLabel", () => {
  assert.deepEqual(savedFilters({ filters: { priority: ["P0", "P1"] }, at: 5 }), { filters: { priority: ["P0", "P1"] }, at: 5 });
  assert.equal(savedFilters(null), null);
  assert.equal(savedFilters({ filters: {} , at: 1 }), null);
  assert.equal(restoredLabel(new Date(2026, 11, 18, 16, 42).getTime()), "Dec 18, 16:42");
  assert.equal(restoredLabel(new Date(2026, 0, 5, 7, 3).getTime()), "Jan 5, 07:03");
});

// ---- round 1 review (T-MXTPTFSRW9Q) ----
import { shiftAvail } from "../_lib/store.js";
import { readFileSync } from "node:fs";

test("shiftAvail: arrows follow the card's status in the configured order, not the rendered subset", () => {
  const all = ["backlog", "todo", "doing", "review", "blocked", "done"];
  assert.deepEqual(shiftAvail(all, "done"), { left: true, right: false });
  assert.deepEqual(shiftAvail(all, "backlog"), { left: false, right: true });
  assert.deepEqual(shiftAvail(all, "doing"), { left: true, right: true });
  assert.deepEqual(shiftAvail(["backlog", "doing"], "doing"), { left: true, right: false });
  assert.deepEqual(shiftAvail(["backlog", "doing"], "done"), { left: false, right: false }); // a hidden status: no arrows
});

test("Done column, board and list view: a Done card has a left arrow and no right arrow", () => {
  const b = open();
  const doneId = b.columns().find((c) => c.id === "done").cards[0].id;
  for (const view of ["board", "list"]) {
    b.view = view;
    const r = render(b);
    assert.ok(r.ids.includes(`l-${doneId}`), `${view}: left arrow`);
    assert.ok(!r.ids.includes(`r-${doneId}`), `${view}: no right arrow`);
  }
});

test("expanded columns are responsive: min_w(188), max_w(470), flexible growth without shrinking below 188; collapsed stays w(52) flex_none", () => {
  const b = open();
  b.collapse("blocked", cx);
  const r = render(b);
  const walk = (n, out = []) => { if (!n) return out; out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
  const nodes = walk(r.root[NODE]);
  for (const id of ["backlog", "todo", "doing", "review", "done"]) {
    const col = nodes.find((n) => n.id === `col-${id}`);
    assert.ok(col, `col-${id} rendered`);
    assert.deepEqual(col.args.min_w, [188], `col-${id}: min_w(188)`);
    assert.deepEqual(col.args.max_w, [470], `col-${id}: max_w(470)`);
    assert.ok(col.calls.includes("flex_grow_1") || col.calls.includes("flex_1"), `col-${id}: flexible growth`);
    assert.ok(col.calls.includes("flex_shrink_0"), `col-${id}: does not shrink below min_w`);
    assert.ok(!col.calls.includes("flex_none"), `col-${id}: not fixed flex_none`);
  }
  const collapsed = nodes.find((n) => n.id === "col-blocked");
  assert.ok(collapsed?.calls.includes("flex_none"), "collapsed column stays flex_none");
  assert.deepEqual(collapsed?.args.w, [52], "collapsed column stays w(52)");
});

test("visible_columns=[done]: New targets done and Done column renders alone", () => {
  CFG.setSettings("drover-board", { visible_columns: ["done"] });
  try {
    const b = open();
    assert.equal(b.newColumn(), "done");
    assert.deepEqual(b.columns().map((c) => c.id), ["done"]);
    const r = render(b);
    assert.ok(r.ids.includes("col-done") && !r.ids.includes("col-todo"));
  } finally { CFG.setSettings("drover-board", {}); }
});
