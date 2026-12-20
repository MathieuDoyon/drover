// Agent sidebar layout settling (T-MXTFCP5TN5O): the live pure rule behind the drover-t3-inbox sidebar swap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SIDEBAR, NATIVE, HID_KEY, sidebarSettle } from "./agentside.js";

const node = (id, hidden = false, kids) => ({ id, hidden, children: kids });
const root = ({ spaces = false, agents = false, side = true } = {}) => node("root", false, [node("sidebar", false, [node("sidebar-lists", false, [node("spaces", spaces), node("agents", agents), node(SIDEBAR, side)])])]);

test("settle: on hides the two native blocks this feature found shown, shows the agent sidebar, and records what it hid", () => {
  assert.deepEqual(sidebarSettle({ on: true, root: root(), hid: [] }), { commands: [["layout.hide", { id: "spaces" }], ["layout.hide", { id: "agents" }], ["layout.show", { id: SIDEBAR }]], hid: ["spaces", "agents"] });
  assert.deepEqual(sidebarSettle({ on: true, root: root({ spaces: true }), hid: [] }), { commands: [["layout.hide", { id: "agents" }], ["layout.show", { id: SIDEBAR }]], hid: ["agents"] }, "a block the owner had hidden is not ours");
  assert.deepEqual(sidebarSettle({ on: true, root: root({ spaces: true, agents: true, side: false }), hid: ["spaces", "agents"] }), { commands: [], hid: ["spaces", "agents"] }, "settled: no command, the record stays");
});

test("settle: never enabled leaves today's sidebar alone, whatever its visibility (both native blocks hidden included)", () => {
  for (const r of [root(), root({ spaces: true, agents: true }), root({ spaces: true }), root({ agents: true })]) assert.deepEqual(sidebarSettle({ on: false, root: r, hid: [] }), { commands: [], hid: [] });
});

test("settle: on -> off restores only what this feature hid, and hides the agent sidebar", () => {
  assert.deepEqual(sidebarSettle({ on: false, root: root({ spaces: true, agents: true, side: false }), hid: ["spaces", "agents"] }), { commands: [["layout.show", { id: "spaces" }], ["layout.show", { id: "agents" }], ["layout.hide", { id: SIDEBAR }]], hid: [] });
  assert.deepEqual(sidebarSettle({ on: false, root: root({ spaces: true, agents: true, side: false }), hid: ["agents"] }), { commands: [["layout.show", { id: "agents" }], ["layout.hide", { id: SIDEBAR }]], hid: [] }, "spaces was hidden by the owner before: it stays hidden");
  assert.deepEqual(sidebarSettle({ on: false, root: root({ side: false }), hid: [] }), { commands: [["layout.hide", { id: SIDEBAR }]], hid: [] }, "nothing recorded: only the agent sidebar goes");
  assert.deepEqual(sidebarSettle({ on: false, root: root({ spaces: true, agents: true, side: true }), hid: ["spaces", "agents"] }), { commands: [["layout.show", { id: "spaces" }], ["layout.show", { id: "agents" }]], hid: [] }, "a half applied state heals back what was recorded");
});

test("settle: a layout without the agent sidebar block gets no command and keeps its record", () => {
  const plain = node("root", false, [node("spaces", true), node("agents", false)]);
  assert.deepEqual(sidebarSettle({ on: false, root: plain, hid: [] }), { commands: [], hid: [] });
  assert.deepEqual(sidebarSettle({ on: true, root: plain, hid: [] }), { commands: [], hid: [] }, "no block to show: the native lists stay");
  assert.deepEqual(NATIVE, ["spaces", "agents"]);
  assert.equal(HID_KEY, "drover.agentside.hid");
});
