// TR1 (T-MXTPTXDVE4X): the one right dock. The Drover sidebar (layout node "drover") and the right column (node "panel": Files / Changes)
// share one place on the right: one at a time, never both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dockOf, dockToggle, dockSettle, shownIn, PANEL_VIEWS, PANEL_TABS } from "./dock.js";

const hide = (id) => ["layout.hide", { id }];
const show = (id) => ["layout.show", { id }];

test("dockOf names what the dock shows: drover, column, nothing, or both (a state to repair)", () => {
  assert.equal(dockOf({ drover: true, panel: false }), "drover");
  assert.equal(dockOf({ drover: false, panel: true }), "column");
  assert.equal(dockOf({ drover: false, panel: false }), null);
  assert.equal(dockOf({ drover: true, panel: true }), "both");
});

test("shownIn reads the layout tree: a node counts as shown when it exists and is not hidden", () => {
  const root = { id: "root", children: [{ id: "drover", hidden: false }, { id: "panel", hidden: true }] };
  assert.equal(shownIn(root, "drover"), true);
  assert.equal(shownIn(root, "panel"), false);
  assert.equal(shownIn(root, "nope"), false);
  assert.equal(shownIn(null, "drover"), false);
});

test("opening the Drover sidebar closes the right column first, then shows the sidebar", () => {
  assert.deepEqual(dockToggle("drover", { drover: false, panel: true }), [hide("panel"), show("drover")]);
  assert.deepEqual(dockToggle("drover", { drover: false, panel: false }), [show("drover")]);
});

test("the Drover sidebar button on an open sidebar closes it", () => {
  assert.deepEqual(dockToggle("drover", { drover: true, panel: false }), [hide("drover")]);
});

test("opening the right column closes the Drover sidebar, picks a view (Files by default) and shows the column", () => {
  assert.deepEqual(dockToggle("column", { drover: true, panel: false }), [hide("drover"), ["layout.select", { stack: "panel-body", child: "files" }], show("panel")]);
  assert.deepEqual(dockToggle("column", { drover: false, panel: false, view: "changes" }), [["layout.select", { stack: "panel-body", child: "changes" }], show("panel")]);
  assert.deepEqual(dockToggle("column", { drover: false, panel: false, view: "bogus" })[0], ["layout.select", { stack: "panel-body", child: "files" }], "an unknown view falls back to Files");
});

test("the right column button on an open column closes it", () => {
  assert.deepEqual(dockToggle("column", { drover: false, panel: true }), [hide("panel")]);
});

test("a click never leaves both docks open, from any of the four states", () => {
  for (const drover of [false, true]) for (const panel of [false, true]) for (const want of ["drover", "column"]) {
    let s = { drover, panel };
    for (const [cmd, a] of dockToggle(want, s)) {
      const on = cmd === "layout.show";
      if (cmd === "layout.select") continue;
      if (a.id === "drover") s = { ...s, drover: on };
      if (a.id === "panel") s = { ...s, panel: on };
    }
    assert.notEqual(dockOf(s), "both", `${want} from ${JSON.stringify({ drover, panel })}`);
  }
});

test("dockSettle repairs both-open (a key or a saved layout opened the second): the one that was open before is closed", () => {
  assert.deepEqual(dockSettle({ drover: true, panel: true, last: "drover" }), [hide("drover")]);
  assert.deepEqual(dockSettle({ drover: true, panel: true, last: "column" }), [hide("panel")]);
  assert.deepEqual(dockSettle({ drover: true, panel: true, last: null }), [hide("panel")], "nothing known: the Drover sidebar stays (it is the default dock)");
  assert.deepEqual(dockSettle({ drover: true, panel: false, last: null }), []);
  assert.deepEqual(dockSettle({ drover: false, panel: false, last: "drover" }), []);
});

test("dockSettle follows the two Settings switches: a dock whose switch is off is closed", () => {
  assert.deepEqual(dockSettle({ drover: true, panel: false, last: null, droverButton: false }), [hide("drover")]);
  assert.deepEqual(dockSettle({ drover: false, panel: true, last: null, rightColumn: false }), [hide("panel")]);
  assert.deepEqual(dockSettle({ drover: true, panel: true, last: null, droverButton: false, rightColumn: false }), [hide("drover"), hide("panel")]);
  assert.deepEqual(dockSettle({ drover: true, panel: false, last: null, droverButton: true, rightColumn: false }), []);
});

test("dockToggle is refused for a dock whose switch is off", () => {
  assert.deepEqual(dockToggle("drover", { drover: false, panel: true, droverButton: false }), []);
  assert.deepEqual(dockToggle("column", { drover: true, panel: false, rightColumn: false }), []);
});

test("the right column has only Files and Changes views (no Browser tab)", () => {
  assert.deepEqual(PANEL_VIEWS, ["files", "changes"]);
  assert.deepEqual(PANEL_TABS, ["files", "changes"]);
  assert.deepEqual(dockToggle("column", { drover: false, panel: false, view: "browser" })[0], ["layout.select", { stack: "panel-body", child: "files" }], "browser is not a tab and falls back to Files");
});
