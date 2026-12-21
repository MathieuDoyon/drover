// T-MWO2HFFHWRB Rev 3: one navigation function for the Needs-you page. Pure: it returns commands, the caller runs them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { showPage, pageOf, runPage, healNeedsClicks } from "../_lib/needsnav.js";

const lay = ({ column = false, room = false, tasks = false, needs = true } = {}) => ({
  id: "root", type: "row", children: [{ id: "work", type: "column", children: [{ id: "drover", type: "column", hidden: column, children: [
    { id: "drover-switch", type: "block" }, { id: "drover-room", type: "block", hidden: room }, { id: "drover-tasks", type: "block", hidden: tasks }, { id: "drover-needs", type: "block", hidden: needs },
  ] }] }],
});

test("showPage('room'): show Room and Tasks, hide Needs you", () => {
  assert.deepEqual(showPage("room"), [["layout.show", { id: "drover-room" }], ["layout.show", { id: "drover-tasks" }], ["layout.hide", { id: "drover-needs" }]]);
});

test("showPage('needs'): show the column first (it may be hidden), hide Room and Tasks, show Needs you", () => {
  assert.deepEqual(showPage("needs"), [["layout.show", { id: "drover" }], ["layout.hide", { id: "drover-room" }], ["layout.hide", { id: "drover-tasks" }], ["layout.show", { id: "drover-needs" }]]);
});

test("showPage: an unknown page is the room page", () => {
  assert.deepEqual(showPage("x"), showPage("room"));
  assert.deepEqual(showPage(undefined), showPage("room"));
});

test("pageOf: needs shown and room hidden is the needs page", () => {
  assert.equal(pageOf(lay({ room: true, tasks: true, needs: false })), "needs");
});

test("pageOf: the default layout (needs hidden) is the room page", () => {
  assert.equal(pageOf(lay()), "room");
});

test("pageOf: a half-applied state reads as room (needs shown but room still shown, or room hidden but needs hidden)", () => {
  assert.equal(pageOf(lay({ room: false, needs: false })), "room");
  assert.equal(pageOf(lay({ room: true, needs: true })), "room");
});

test("pageOf: a layout with none of these nodes, or no layout, is room", () => {
  assert.equal(pageOf({ id: "root", type: "row", children: [] }), "room");
  assert.equal(pageOf(null), "room");
  assert.equal(pageOf(undefined), "room");
});

test("pageOf: the hidden column does not change the page (the chip click shows the column itself)", () => {
  assert.equal(pageOf(lay({ column: true, room: true, tasks: true, needs: false })), "needs");
});

test("a half-applied state heals: running showPage('room') from it ends on the room page", () => {
  const state = { "drover-room": true, "drover-tasks": false, "drover-needs": false }; // room hidden, needs hidden: nothing shows
  for (const [cmd, { id }] of showPage("room")) if (id in state) state[id] = cmd === "layout.hide";
  assert.deepEqual(state, { "drover-room": false, "drover-tasks": false, "drover-needs": true });
});

test("runPage runs every command in order with the host's run()", () => {
  const seen = [];
  runPage((c, a) => seen.push([c, a]), "needs");
  assert.deepEqual(seen, showPage("needs"));
});

// ---- T-MXWC4G0Q985: the upgrade heal. The default layout dropped the Needs-you page, but clicks persisted from the old
// Needs page hide drover-room and drover-tasks under their unchanged ids — an empty right dock with no way back.
const SHOW_ROOM = ["layout.show", { id: "drover-room" }], SHOW_TASKS = ["layout.show", { id: "drover-tasks" }];
const tree = ({ room, tasks, needs = null, column = false }) => ({
  id: "root", type: "row", children: [{ id: "drover", type: "column", hidden: column, children: [
    { id: "drover-room", type: "block", hidden: room }, { id: "drover-tasks", type: "block", hidden: tasks },
    ...(needs === null ? [] : [{ id: "drover-needs", type: "block", hidden: needs }]),
  ] }],
});

test("healNeedsClicks: no Needs block and both children hidden (the persisted Needs-page clicks) shows Room and Tasks", () => {
  assert.deepEqual(healNeedsClicks(tree({ room: true, tasks: true })), [SHOW_ROOM, SHOW_TASKS]);
});

test("healNeedsClicks: the heal fires while the column itself is hidden too (cmd-alt-b then finds content, never an empty column)", () => {
  assert.deepEqual(healNeedsClicks(tree({ room: true, tasks: true, column: true })), [SHOW_ROOM, SHOW_TASKS]);
  assert.deepEqual(healNeedsClicks(tree({ room: true, tasks: true, column: false })).map(([, a]) => a.id), ["drover-room", "drover-tasks"], "never the column: the owner's cmd-alt-b hide is respected");
});

test("healNeedsClicks: one child visible is left alone (a deliberate or half-applied state is not the Needs-page signature)", () => {
  assert.deepEqual(healNeedsClicks(tree({ room: true, tasks: false })), []);
  assert.deepEqual(healNeedsClicks(tree({ room: false, tasks: true })), []);
  assert.deepEqual(healNeedsClicks(tree({ room: false, tasks: false })), []);
});

test("healNeedsClicks: a compatibility layout with a Needs block is never touched, even with both children hidden (the Needs page is showing)", () => {
  assert.deepEqual(healNeedsClicks(tree({ room: true, tasks: true, needs: false })), []);
  assert.deepEqual(healNeedsClicks(tree({ room: true, tasks: true, needs: true })), []);
});

test("healNeedsClicks: a layout without the drover column, a column without the children, or no layout: nothing to do", () => {
  assert.deepEqual(healNeedsClicks({ id: "root", type: "row", children: [] }), []);
  assert.deepEqual(healNeedsClicks({ id: "drover", type: "column", children: [{ id: "drover-room", type: "block", hidden: true }] }), []);
  assert.deepEqual(healNeedsClicks(null), []);
  assert.deepEqual(healNeedsClicks(undefined), []);
});

test("healNeedsClicks is idempotent: after applying its commands nothing more is emitted", () => {
  const t = tree({ room: true, tasks: true });
  for (const [cmd, { id }] of healNeedsClicks(t)) {
    const n = t.children[0].children.find((c) => c.id === id);
    if (cmd === "layout.show") n.hidden = false;
  }
  assert.deepEqual(healNeedsClicks(t), []);
});
