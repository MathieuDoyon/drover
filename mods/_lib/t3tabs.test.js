// T3 tabs (T-MXTFCOSXCVA): the pure rules behind the slim tabs, the breadcrumb split and the close that must not mark a neighbour seen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { t3View, closePlan } from "./t3tabs.js";

const tab = (id, index, active = false) => ({ id, index, name: id, active, status: null });
const ag = (address, tabId, status = "idle", extra = {}) => ({ address, tab: tabId, tab_name: tabId, title: `agent ${address}`, status, pane: `p-${address}`, ...extra });
const term = (address, parent = null, turn = 3) => ({ address, parent, turn });
const space = (tabs) => ({ id: "s1", name: "drover-herdr", active: true, tabs });

test("the breadcrumb holds the agent in view; the strip holds its sub-agents and the agent-less tabs, not the other agents", () => {
  const sp = space([tab("a", 1, true), tab("b", 2), tab("sub", 3), tab("sh", 4), tab("other", 5)]);
  const agents = [ag("t1", "a", "working"), ag("t2", "b", "done"), ag("t3", "sub"), ag("t4", "other")];
  const terms = [term("t1"), term("t2"), term("t3", "t1"), term("t4")];
  const v = t3View({ space: sp, agents, terminals: terms });
  assert.equal(v.project, "drover-herdr");
  assert.equal(v.viewed.address, "t1");
  assert.deepEqual(v.strip, ["sub", "sh"], "the viewed agent's sub-agent and the tab with no agent; not b, not other, not the tab in view");
  assert.deepEqual(v.popover.map((r) => r.address), ["t1", "t2", "t3", "t4"], "the popover lists every agent of the space, in tab order");
  assert.equal(v.popover.find((r) => r.address === "t1").active, true);
});

test("a sub-agent in view: its parent agent's tab moves to the breadcrumb, out of the strip", () => {
  const sp = space([tab("a", 1), tab("sub", 2, true), tab("sh", 3)]);
  const agents = [ag("t1", "a"), ag("t3", "sub")];
  const v = t3View({ space: sp, agents, terminals: [term("t1"), term("t3", "t1")] });
  assert.equal(v.viewed.address, "t3");
  assert.equal(v.parent.address, "t1");
  assert.deepEqual(v.strip, ["sh"]);
});

test("a tab with no agent in view: the breadcrumb keeps the last agent looked at, and the strip is the agent-less tabs plus that agent's sub-agents", () => {
  const sp = space([tab("a", 1), tab("sh", 2, true), tab("sh2", 3)]);
  const agents = [ag("t1", "a")];
  const v = t3View({ space: sp, agents, terminals: [term("t1")], last: "t1" });
  assert.equal(v.viewed.address, "t1");
  assert.deepEqual(v.strip, ["sh", "sh2"], "the tab in view stays reachable, shown active");
});

test("no agent at all: no breadcrumb agent, every tab in the strip", () => {
  const v = t3View({ space: space([tab("sh", 1, true), tab("sh2", 2)]), agents: [], terminals: [] });
  assert.equal(v.viewed, null);
  assert.deepEqual(v.strip, ["sh", "sh2"]);
  assert.deepEqual(v.order, []);
});

test("order lists the agents as the popover does (setAgentOrder follows the list)", () => {
  const sp = space([tab("a", 1, true), tab("b", 2), tab("c", 3)]);
  const v = t3View({ space: sp, agents: [ag("t9", "c"), ag("t1", "a"), ag("t5", "b")], terminals: [] });
  assert.deepEqual(v.order, ["t1", "t5", "t9"]);
  assert.deepEqual(v.order, v.popover.map((r) => r.address));
});

test("closing the tab in view selects the nearest tab with no Done agent first, so Herdr's own neighbour pick never shows the Done one", () => {
  const sp = space([tab("a", 1, true), tab("b", 2), tab("c", 3)]);
  const agents = [ag("t2", "b", "done")];
  const p = closePlan({ space: sp, closingId: "a", agents, terminals: [term("t2", null, 5)] });
  assert.equal(p.select, "c", "b is the right-hand neighbour and holds a Done agent: skip it");
  assert.deepEqual(p.payBack, []);
});

test("closing a tab that is not in view needs no selection", () => {
  const sp = space([tab("a", 1, true), tab("b", 2), tab("c", 3)]);
  const p = closePlan({ space: sp, closingId: "c", agents: [ag("t2", "b", "done")], terminals: [] });
  assert.equal(p.select, null);
  assert.deepEqual(p.payBack, []);
});

test("every other tab holds a Done agent: select the nearest and give its unread back (herdr.seen = turn - 1)", () => {
  const sp = space([tab("a", 1, true), tab("b", 2), tab("c", 3)]);
  const agents = [ag("t2", "b", "done"), ag("t3", "c", "done")];
  const p = closePlan({ space: sp, closingId: "a", agents, terminals: [term("t2", null, 5), term("t3", null, 7)] });
  assert.equal(p.select, "b");
  assert.deepEqual(p.payBack, [{ address: "t2", seen: 4 }]);
});

test("closing the only tab selects nothing", () => {
  const p = closePlan({ space: space([tab("a", 1, true)]), closingId: "a", agents: [], terminals: [] });
  assert.equal(p.select, null);
});

test("split panes: the viewed agent is the focused one, and its parent in the same tab goes to the breadcrumb", () => {
  const sp = space([tab("a", 1, true), tab("sh", 2)]);
  const two = [ag("t1", "a", "idle", { focused: false }), ag("t2", "a", "idle", { focused: true })];
  const v = t3View({ space: sp, agents: two, terminals: [term("t1"), term("t2")] });
  assert.equal(v.viewed.address, "t2", "two agents in one tab: the focused one, not the first");
  const kid = [ag("t1", "a", "idle", { focused: false }), ag("t2", "a", "idle", { focused: true })];
  const w = t3View({ space: sp, agents: kid, terminals: [term("t1"), term("t2", "t1")] });
  assert.equal(w.viewed.address, "t2");
  assert.equal(w.parent.address, "t1", "the parent is found even when both share the tab");
  const none = t3View({ space: sp, agents: [ag("t1", "a"), ag("t2", "a")], terminals: [term("t1"), term("t2")] });
  assert.equal(none.viewed.address, "t1", "no focused agent: the first top-level one, as before");
});

test("T-MXTFCP5TN5O: the project popover list holds every tab in tab order: agents as agent rows, a tab with no agent as a tab row", () => {
  const sp = space([tab("a", 1, true), tab("sh", 2), tab("b", 3)]);
  const v = t3View({ space: sp, agents: [ag("t1", "a"), ag("t2", "b")], terminals: [term("t1"), term("t2")] });
  assert.deepEqual(v.list.map((r) => [r.kind, r.kind === "agent" ? r.address : r.tabId]), [["agent", "t1"], ["tab", "sh"], ["agent", "t2"]]);
  assert.equal(v.list[1].name, "sh");
  assert.deepEqual(v.popover.map((r) => r.address), ["t1", "t2"], "the agent order (setAgentOrder) is unchanged");
  const shellOnly = t3View({ space: space([tab("z1", 1), tab("z2", 2)]), agents: [], terminals: [] });
  assert.deepEqual(shellOnly.list.map((r) => r.tabId), ["z1", "z2"]);
});
