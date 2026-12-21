// T-MWGM0XUUWJT (#34): Report to Drover defaults to the Drover of the sidebar's space.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("./hooks.js", import.meta.url);
let host;
beforeEach(() => {
  host = globalThis.__host = { appHome: "/app", home: "/h", props: {}, notified: [], terminals: [],
    focused: { space: "s1", terminal: "tTodos" },
    spaces: [{ id: "s1", name: "herdr", tabs: [{ id: "tab1" }] }, { id: "s2", name: "gallery-all", tabs: [{ id: "tab2" }] }],
    panes: [{ terminal: "t1", tab: "tab1" }, { terminal: "t2", tab: "tab2" }],
    state: { "drover.agents": { agents: [{ id: "drover", name: "Drover", command: "claude", instructions: "", version: 1 }], squads: [] }, "drover.runs": [
      { id: "R1", started: 1, terminals: [{ address: "t1", agent: "drover", name: "Drover" }] },
      { id: "R2", started: 9, terminals: [{ address: "t2", agent: "drover", name: "Drover" }] }] },
    readTextFile: async () => JSON.stringify({ settings: { default_report: true } }) };
});
const { droverList, startOptions } = await import("../_lib/io.js");

test("droverList: both Drovers on screen with their space, newest first", () => {
  assert.deepEqual(droverList().map((c) => [c.address, c.spaceName]), [["t2", "gallery-all"], ["t1", "herdr"]]);
});

test("startOptions: reports to the Drover in the focused space, not the newest one elsewhere", async () => {
  assert.equal((await startOptions()).reportTo, "t1");
  host.focused = { space: "s2" };
  assert.equal((await startOptions()).reportTo, "t2");
});

// The picker: default = Drover of the space the sidebar is in; 2+ Drovers show the list; a choice is for this launch only.
const { default: Agents } = await import("../drover-agents/main.js");
const C = await import("../_lib/config.js");
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);
test("picker: defaults to the same-space Drover, lists both, a pick applies to this picker only", async () => {
  host.props = { overlay: "o", pick: "T-1" };
  host.state["drover.tasks"] = [{ id: "T-1", title: "t", desc: "", column: "todo", priority: "P2", tags: [], notes: [], created: 1 }];
  host.state["drover.agents"] = { agents: [{ id: "claude", name: "Claude", command: "claude", instructions: "", version: 1 }], squads: [] };
  const cx = { notify() {}, spawn: (fn) => Promise.resolve().then(() => fn(cx)), timer: { every() {} } };
  const v = new Agents(); v.init({}, cx);
  await until(() => C.ready("drover-agents"), "the picker's settings layer loaded");
  const p = v.dialog;
  assert.equal(p.droverAt(), "t1", "same space as the sidebar");
  globalThis.__rec = { ids: [], texts: [] };
  p.render(cx);
  assert.ok(globalThis.__rec.ids.includes("trig-drover"), "2 Drovers: the picker list");
  assert.ok(globalThis.__rec.ids.includes("drover-t2") && globalThis.__rec.ids.includes("drover-t1"));
  assert.ok(globalThis.__rec.texts.includes("Drover · gallery-all · t2"));
  globalThis.__rec = null;
  p.picked.drover = "t2";
  assert.equal(p.droverAt(), "t2");
});

test("picker: Report to uses the custom Main coordinator's display name", async () => {
  host.props = { overlay: "o", pick: "T-1" };
  host.state["drover.tasks"] = [{ id: "T-1", title: "t", desc: "", column: "todo", priority: "P2", tags: [], notes: [], created: 1 }];
  host.state["drover.agents"] = { agents: [
    { id: "boss", name: "Boss", command: "claude", instructions: "", version: 1, coordinator: true },
    { id: "claude", name: "Claude", command: "claude", instructions: "", version: 1 },
  ], squads: [] };
  host.state["drover.runs"] = [{ id: "RB", started: 1, terminals: [{ address: "t1", agent: "boss", name: "Boss", coordinator: true }] }];
  host.panes = [{ terminal: "t1", tab: "tab1" }];
  const cx = { notify() {}, spawn: (fn) => Promise.resolve().then(() => fn(cx)), timer: { every() {} } };
  const v = new Agents(); v.init({}, cx);
  await until(() => C.ready("drover-agents"), "the picker's settings layer loaded");
  globalThis.__rec = { ids: [], texts: [] };
  v.dialog.render(cx);
  assert.ok(globalThis.__rec.texts.some((x) => x.includes("Report to Boss")), JSON.stringify(globalThis.__rec.texts));
  assert.equal(globalThis.__rec.texts.some((x) => x.includes("Report to Drover")), false);
  // The enabled report row, not the disabled look-alike: the live coordinator terminal is found and shown with its address.
  assert.ok(globalThis.__rec.texts.some((x) => x.includes("Report to Boss (t1)")), `enabled row carries the live terminal: ${JSON.stringify(globalThis.__rec.texts)}`);
  assert.equal(globalThis.__rec.texts.some((x) => x.includes("is not running")), false, "no disabled branch while the coordinator is live");
  const p = v.dialog;
  assert.equal(p.droverAt(), "t1", "the frozen coordinator terminal is the report target");
  globalThis.__rec = null;
});
