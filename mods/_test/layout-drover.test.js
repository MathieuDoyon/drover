// T-MWO2HFFHWRB Rev 3: the shipped drover layout. Shape only (no app is launched): unique ids, only documented node types and fields,
// the Needs-you page hidden by default, the switch on top of the drover column.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const doc = JSON.parse(readFileSync(new URL("../_layouts/drover.json", import.meta.url), "utf8"));
const walk = (n, out = []) => { out.push(n); for (const c of n.children ?? []) walk(c, out); return out; };
const nodes = walk(doc);
const byId = (id) => nodes.find((n) => n.id === id);
const TYPES = ["block", "row", "column", "stack"];
const NODE_FIELDS = ["id", "type", "size", "min", "max", "hidden", "children", "content", "active", "header", "background", "resizable", "padding", "gap", "window_drag"];
const ROOT_ONLY = ["titlebar", "traffic_lights", "terminal_padding", "divider"];

test("node ids are unique", () => {
  const ids = nodes.map((n) => n.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test("only documented node types and fields", () => {
  for (const n of nodes) {
    assert.ok(TYPES.includes(n.type), `${n.id}: type ${n.type}`);
    for (const k of Object.keys(n)) assert.ok(NODE_FIELDS.includes(k) || (n === doc && ROOT_ONLY.includes(k)), `${n.id}: field ${k}`);
    if (n.type === "block") assert.ok(n.content, `${n.id}: a block has content`);
  }
});

test("the drover column holds the switch, Room, Tasks and a hidden Needs you page, in that order", () => {
  const col = byId("drover");
  assert.equal(col.type, "column");
  assert.deepEqual(col.children.map((c) => c.id), ["drover-switch", "drover-room", "drover-tasks", "drover-needs"]);
  assert.deepEqual(byId("drover-switch").size, { px: 34 });
  assert.equal(byId("drover-switch").content.mod, "drover-switch");
  assert.equal(byId("drover-needs").content.mod, "drover-needs");
  assert.equal(byId("drover-needs").hidden, true, "Room + Tasks is the default page");
  assert.deepEqual(byId("drover-needs").size, { weight: 1 });
  assert.ok(!byId("drover-room").hidden && !byId("drover-tasks").hidden);
  assert.ok(!col.hidden, "the column id stays `drover`: the Tasks capsule toggles it");
});

test("every id the navigation commands name exists in the layout", () => {
  for (const id of ["drover", "drover-room", "drover-tasks", "drover-needs"]) assert.ok(byId(id), id);
});

test("S1: drover-nav is the first child of root, 64 px, chrome background, and the drag area under the traffic lights", () => {
  assert.equal(doc.children[0].id, "nav");
  const nav = byId("nav");
  assert.equal(nav.type, "block");
  assert.deepEqual(nav.size, { px: 64 });
  assert.equal(nav.content.mod, "drover-nav");
  assert.equal(nav.background, "chrome");
  assert.equal(nav.window_drag, true, "the strip under the traffic lights drags the window, like the tab bar");
  assert.deepEqual(doc.children.slice(1).map((c) => c.id), ["sidebar", "work"], "the sidebar and the work column are unchanged");
  assert.deepEqual(doc.traffic_lights, [12, 16], "the lights stay at the top left, over the nav");
});

test("S1: the right mod sidebar and the panel column stay in the layout", () => {
  for (const id of ["sidebar", "panel", "drover"]) assert.ok(byId(id), id);
});
