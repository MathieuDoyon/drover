// S1 (#145): the left nav's pure model. The generated commands are asserted, not the ITEMS constants.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as NAVLIB from "../_lib/nav.js";
import { ITEMS, actionFor, activeItem, items } from "../_lib/nav.js";

const pane = (tab, mod) => ({ tab, mod });
// One active space. `tabs`: [id, name, active]; `panes`: [tab, mod].
const state = (tabs = [], panes = []) => ({
  spaces: [{ active: true, tabs: tabs.map(([id, name, active]) => ({ id, name, active: Boolean(active) })) }],
  panes: panes.map(([tab, mod]) => pane(tab, mod)),
});
const on = () => true;
const act = (id, st = state(), enabled = on) => actionFor(id, { ...st, enabled });

test("items: top Work, Runs, Sources, Projects, Wakeups; bottom Squads then Settings last; no Needs you, no Tasks, no Changes", () => {
  assert.deepEqual(ITEMS.map((i) => [i.label, i.zone]), [
    ["Work", "top"], ["Runs", "top"], ["Sources", "top"], ["Projects", "top"], ["Wakeups", "top"], ["Squads", "bottom"], ["Settings", "bottom"],
  ]);
  assert.deepEqual(ITEMS.map((i) => i.id), ["work", "runs", "sources", "projects", "wakeups", "squads", "settings"]);
});

test("a screen item opens a new tab when no tab shows the screen", () => {
  assert.deepEqual(act("projects"), { commands: [["tab.new", { name: "Projects", mod: "drover-projects" }]] });
  assert.deepEqual(act("wakeups"), { commands: [["tab.new", { name: "Wakeups", mod: "drover-wakeups" }]] });
});

test("a screen item selects the tab that already shows the screen", () => {
  const st = state([["t1", "Shell"], ["t2", "Projects"]], [["t1", "terminal"], ["t2", "drover-projects"]]);
  assert.deepEqual(act("projects", st), { commands: [["tab.select", { id: "t2" }]] });
});

test("only the active space is searched for an open screen", () => {
  const st = { spaces: [{ active: false, tabs: [{ id: "x", name: "Projects" }] }, { active: true, tabs: [] }], panes: [pane("x", "drover-projects")] };
  assert.deepEqual(actionFor("projects", { ...st, enabled: on }), { commands: [["tab.new", { name: "Projects", mod: "drover-projects" }]] });
});

test("Work opens Board alone in a tab named Work: no split, Tasks stays in the right sidebar", () => {
  assert.deepEqual(act("work"), { commands: [["tab.new", { name: "Work", mod: "drover-board" }] ] });
  const open = state([["t1", "Board"]], [["t1", "drover-board"]]);
  assert.deepEqual(act("work", open), { commands: [["tab.select", { id: "t1" }]] }, "an open Board tab is selected");
  assert.equal(ITEMS.some((i) => i.mods.includes("drover-tasks")), false, "no item opens Tasks");
});

test("Runs opens Runs alone and Squads opens Agents alone (no split); Sources opens Jira | GitHub", () => {
  assert.deepEqual(act("runs"), { commands: [["tab.new", { name: "Runs", mod: "drover-runs" }]] });
  assert.deepEqual(act("squads"), { commands: [["tab.new", { name: "Squads", mod: "drover-agents" }]] });
  const open = state([["t1", "Runs"], ["t2", "Squads"]], [["t1", "drover-runs"], ["t2", "drover-agents"]]);
  assert.deepEqual(act("runs", open), { commands: [["tab.select", { id: "t1" }]] });
  assert.deepEqual(act("squads", open), { commands: [["tab.select", { id: "t2" }]] });
  assert.deepEqual(ITEMS.filter((i) => i.kind === "preset").map((i) => i.id), ["sources"], "Sources is the only preset");
  assert.deepEqual(act("sources").commands, [["tab.new", { name: "Sources", mod: "drover-jira" }], ["pane.split", { direction: "right", mod: "drover-github" }]]);
});

test("a preset selects the tab with its name that already shows the right screen", () => {
  const st = state([["t2", "Sources"]], [["t2", "drover-jira"], ["t2", "drover-github"]]);
  assert.deepEqual(act("sources", st), { commands: [["tab.select", { id: "t2" }]] });
});

test("a tab with the preset's name but not its right screen is not reused", () => {
  const st = state([["t1", "Sources"]], [["t1", "drover-jira"]]);
  assert.equal(act("sources", st).commands[0][0], "tab.new");
});

test("Settings opens the Config dialog", () => {
  assert.deepEqual(act("settings"), { commands: [], overlay: { mod: "drover-config", kind: "dialog", width: 860, height: 620 } });
});

test("a disabled mod gives a disabled item and no action", () => {
  const off = (mod) => (m) => m !== mod;
  assert.equal(act("projects", state(), off("drover-projects")), null);
  assert.equal(items(state(), off("drover-projects")).find((i) => i.id === "projects").disabled, true);
});

test("Runs needs drover-runs only and Squads needs drover-agents only: no cross-disable", () => {
  assert.equal(act("runs", state(), (m) => m !== "drover-runs"), null);
  assert.notEqual(act("runs", state(), (m) => m !== "drover-agents"), null);
  assert.equal(act("squads", state(), (m) => m !== "drover-agents"), null);
  assert.notEqual(act("squads", state(), (m) => m !== "drover-runs"), null);
  const dis = (off) => Object.fromEntries(items(state(), (m) => m !== off).map((i) => [i.id, i.disabled]));
  assert.equal(dis("drover-agents").squads, true);
  assert.equal(dis("drover-agents").runs, false);
  assert.equal(dis("drover-runs").runs, true);
  assert.equal(dis("drover-runs").squads, false);
});

test("a preset needs both screens: a missing companion disables it; Work needs Board only", () => {
  assert.equal(act("work", state(), (m) => m !== "drover-board"), null);
  assert.notEqual(act("work", state(), (m) => m !== "drover-tasks"), null, "Tasks is the sidebar, not part of Work");
  assert.equal(act("sources", state(), (m) => m !== "drover-github"), null);
  assert.equal(items(state(), (m) => m !== "drover-jira").find((i) => i.id === "sources").disabled, true);
  assert.equal(items(state(), (m) => m !== "drover-jira").find((i) => i.id === "work").disabled, false);
});

test("an unknown item id gives no action", () => {
  assert.equal(act("changes"), null);
  assert.equal(act("needs"), null, "Needs you is not a nav item (the right column has its page and switch)");
  assert.equal(act(undefined), null);
});

test("activeItem follows the active tab: either screen of a preset selects its item; Tasks selects none", () => {
  const st = (mod) => state([["t1", "x", true]], [["t1", mod]]);
  assert.equal(activeItem(st("drover-board")), "work");
  assert.equal(activeItem(st("drover-tasks")), null);
  assert.equal(activeItem(st("drover-agents")), "squads", "a tab with only drover-agents: Squads, not Runs");
  assert.equal(activeItem(st("drover-runs")), "runs", "a tab with only drover-runs: Runs, not Squads");
  assert.equal(activeItem(st("drover-jira")), "sources");
  assert.equal(activeItem(st("drover-github")), "sources");
  assert.equal(activeItem(st("drover-projects")), "projects");
  assert.equal(activeItem(st("drover-wakeups")), "wakeups");
});

test("activeItem: an unknown tab leaves no item active", () => {
  assert.equal(activeItem(state([["t1", "Shell", true]], [["t1", "terminal"]])), null);
  assert.equal(items(state([["t1", "Shell", true]], [["t1", "terminal"]]), on).some((i) => i.active), false);
});

test("activeItem: only the active tab counts, not another tab that shows a screen", () => {
  const st = state([["t1", "Shell", true], ["t2", "Projects"]], [["t1", "terminal"], ["t2", "drover-projects"]]);
  assert.equal(activeItem(st), null);
});

test("activeItem: no tabs, no active tab, no space and no panes give null, never a throw", () => {
  assert.equal(activeItem(state()), null);
  assert.equal(activeItem(state([["t1", "x"]], [["t1", "drover-board"]])), null);
  assert.equal(activeItem({ spaces: [{ active: false, tabs: [] }], panes: [] }), null);
  assert.equal(activeItem({ spaces: [], panes: [] }), null);
  assert.equal(activeItem({}), null);
  assert.equal(activeItem(undefined), null);
});

test("items marks exactly the active item", () => {
  const got = items(state([["t1", "x", true]], [["t1", "drover-wakeups"]]), on);
  assert.deepEqual(got.filter((i) => i.active).map((i) => i.id), ["wakeups"]);
  assert.equal(got.length, ITEMS.length);
});

test("items with no tabs: no item is active, nothing throws", () => {
  assert.equal(items({ spaces: [], panes: [] }, on).some((i) => i.active), false);
});

// ---- fix round 1 ----
const focusedPanes = (...ps) => ps.map(([tab, mod, focused]) => ({ tab, mod, focused: Boolean(focused) }));
const mixed = (...ps) => ({ spaces: [{ active: true, tabs: [{ id: "t1", name: "x", active: true }, { id: "t2", name: "y", active: false }] }], panes: focusedPanes(...ps) });

test("activeItem: in a mixed tab the focused pane decides, in either order", () => {
  assert.equal(activeItem(mixed(["t1", "drover-board"], ["t1", "drover-projects", true])), "projects");
  assert.equal(activeItem(mixed(["t1", "drover-projects", true], ["t1", "drover-board"])), "projects");
  assert.equal(activeItem(mixed(["t1", "drover-projects"], ["t1", "drover-board", true])), "work");
  assert.equal(activeItem(mixed(["t1", "drover-wakeups"], ["t1", "drover-jira", true])), "sources");
});

test("activeItem: Runs and Squads side by side in one tab follow the focused pane", () => {
  assert.equal(activeItem(mixed(["t1", "drover-agents", true], ["t1", "drover-runs"])), "squads");
  assert.equal(activeItem(mixed(["t1", "drover-agents"], ["t1", "drover-runs", true])), "runs");
});

test("activeItem: no focused pane in the active tab (focus is in another tab), or a focused pane with no item, falls back to the first match", () => {
  assert.equal(activeItem(mixed(["t1", "drover-board"], ["t1", "drover-projects"])), "work", "no focus info");
  assert.equal(activeItem(mixed(["t1", "drover-projects"], ["t1", "drover-board"], ["t2", "drover-wakeups", true])), "work", "focus is in another tab: ITEMS order wins");
  assert.equal(activeItem(mixed(["t1", "drover-board"], ["t1", "terminal", true])), "work", "a focused terminal has no item");
});

test("activeItem: the focus of another tab never makes an item active in a tab with no screen", () => {
  assert.equal(activeItem(mixed(["t1", "terminal"], ["t2", "drover-projects", true])), null);
});

test("openPreset reuses a tab only when BOTH children exist; a missing left or right child opens the full preset", () => {
  for (const [id, name, left, right] of [["sources", "Sources", "drover-jira", "drover-github"]]) {
    const full = { commands: [["tab.new", { name, mod: left }], ["pane.split", { direction: "right", mod: right }]] };
    assert.deepEqual(act(id, state([["t1", name]], [["t1", right]])), full, `${id}: left missing`);
    assert.deepEqual(act(id, state([["t1", name]], [["t1", left]])), full, `${id}: right missing`);
    assert.deepEqual(act(id, state([["t1", name]], [["t1", left], ["t1", right]])), { commands: [["tab.select", { id: "t1" }]] }, `${id}: both exist`);
    assert.deepEqual(act(id, state([["t1", "Other"]], [["t1", left], ["t1", right]])), full, `${id}: a tab with another name is not reused`);
  }
});

test("the module has no badge, no needs page and no unused helper exports", () => {
  assert.deepEqual(Object.keys(NAVLIB).sort(), ["ITEMS", "actionFor", "activeItem", "items"]);
  const row = items(state([["t1", "x", true]], [["t1", "drover-board"]]), on)[0];
  assert.deepEqual(Object.keys(row).sort(), ["active", "disabled", "id", "label", "zone"], "a row carries no badge");
  assert.equal(items(state(), on).length, ITEMS.length);
});

// ---- fix round 5: a legacy mixed tab (Squads + Runs split by the old preset) ----
const legacy = (focus) => ({
  spaces: [{ active: true, tabs: [{ id: "tl", name: "Squads", active: true }] }],
  panes: [{ pane: "pa", tab: "tl", mod: "drover-agents", focused: focus === "pa" }, { pane: "pr", tab: "tl", mod: "drover-runs", focused: focus === "pr" }],
});

test("a legacy mixed tab: Runs focuses the runs pane, Squads the agents pane, from either focus", () => {
  for (const focus of ["pa", "pr"]) {
    assert.deepEqual(act("runs", legacy(focus)), { commands: [["tab.select", { id: "tl" }], ["pane.focus", { pane: "pr" }]] }, `runs, focus ${focus}`);
    assert.deepEqual(act("squads", legacy(focus)), { commands: [["tab.select", { id: "tl" }], ["pane.focus", { pane: "pa" }]] }, `squads, focus ${focus}`);
  }
});

test("a legacy mixed tab: the commands never close, split, swap or move a pane", () => {
  for (const id of ["runs", "squads"]) for (const [cmd] of act(id, legacy("pa")).commands) assert.ok(["tab.select", "pane.focus"].includes(cmd), `${id}: ${cmd}`);
});

test("a single-pane tab emits only tab.select (the pane is already the whole tab)", () => {
  const st = { spaces: [{ active: true, tabs: [{ id: "t1", name: "Runs", active: true }] }], panes: [{ pane: "p1", tab: "t1", mod: "drover-runs", focused: true }] };
  assert.deepEqual(act("runs", st), { commands: [["tab.select", { id: "t1" }]] });
});

test("a Sources preset tab is reused with tab.select only: both children belong to the one item, so no pane needs the focus", () => {
  const st = { spaces: [{ active: true, tabs: [{ id: "ts", name: "Sources", active: true }] }], panes: [{ pane: "a", tab: "ts", mod: "drover-jira", focused: false }, { pane: "b", tab: "ts", mod: "drover-github", focused: true }] };
  assert.deepEqual(act("sources", st), { commands: [["tab.select", { id: "ts" }]] });
});
