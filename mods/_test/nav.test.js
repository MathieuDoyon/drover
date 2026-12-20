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

test("items: top Agents, Work, Runs, Sources, Projects, Wakeups, Artifacts; bottom Squads then Settings last; no Needs you, no Tasks, no Changes", () => {
  assert.deepEqual(ITEMS.map((i) => [i.label, i.zone]), [
    ["Agents", "top"], ["Work", "top"], ["Runs", "top"], ["Sources", "top"], ["Projects", "top"], ["Wakeups", "top"], ["Artifacts", "top"], ["Squads", "bottom"], ["Settings", "bottom"],
  ]);
  assert.deepEqual(ITEMS.map((i) => i.id), ["agents", "work", "runs", "sources", "projects", "wakeups", "artifacts", "squads", "settings"]);
});

test("Agents and Artifacts are page-only items: with Full pages off they have no action and are not listed", () => {
  for (const id of ["agents", "artifacts"]) {
    assert.equal(actionFor(id, { ...state(), enabled: on }), null, id);
    assert.equal(actionFor(id, { ...state(), enabled: on, full: false, page: "page-agents" }), null, `${id}: page given, full off`);
    assert.equal(items(state(), on).some((i) => i.id === id), false, `${id} not listed`);
    assert.equal(items({ ...state(), full: true, page: "page-agents" }, on).some((i) => i.id === id), true, `${id} listed on pages`);
  }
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
  assert.equal(got.length, ITEMS.filter((i) => i.kind !== "page").length);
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
  assert.deepEqual(Object.keys(NAVLIB).sort(), ["ITEMS", "PAGES", "PAGE_STACK", "actionFor", "activeItem", "focusKey", "items", "leavesPage", "nextFocus", "sidebarPlan"]);
  const row = items(state([["t1", "x", true]], [["t1", "drover-board"]]), on)[0];
  assert.deepEqual(Object.keys(row).sort(), ["active", "disabled", "id", "label", "zone"], "a row carries no badge");
  assert.equal(items(state(), on).length, ITEMS.filter((i) => i.kind !== "page").length);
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

// ---- FP1: full pages. With `full` on, a nav click selects a child of the `pages` stack: it never opens, selects or splits a tab.
const SEL = (child) => [["layout.select", { stack: "pages", child: `page-${child}` }]]; // child ids carry a page- prefix: `work` and `agents` are taken by the work column and the sidebar list
const full = (page = "agents", st = state(), enabled = on) => ({ ...st, enabled, full: true, page: `page-${page}` }); // `page` is the stack's active child id
const anyTab = (cmds) => cmds.some(([c]) => c.startsWith("tab.") || c.startsWith("pane."));

test("full pages: every screen item selects its stack child and never touches a tab, even when a tab already shows the screen", () => {
  const open = state([["t1", "Runs"]], [["t1", "drover-runs"]]);
  for (const [id, child] of [["work", "work"], ["runs", "runs"], ["sources", "sources"], ["projects", "projects"], ["wakeups", "wakeups"], ["squads", "squads"], ["artifacts", "artifacts"]]) {
    assert.deepEqual(actionFor(id, full("agents", open)), { commands: SEL(child) }, id);
    assert.deepEqual(actionFor(id, full("agents", state())), { commands: SEL(child) }, `${id}: no tab.new`);
  }
});

test("full pages: the item of the shown page, clicked again, returns to the agents child", () => {
  assert.deepEqual(actionFor("runs", full("runs")), { commands: SEL("agents") });
  assert.deepEqual(actionFor("runs", full("wakeups")), { commands: SEL("runs") }, "another page: select it");
});

test("full pages: leaving a page has its own action (agents), and the pure result never contains a tab command", () => {
  assert.deepEqual(actionFor("agents", full("runs")), { commands: SEL("agents") });
  assert.deepEqual(actionFor("agents", full("agents")), { commands: [] }, "already there: nothing to run (compare guard)");
  for (const id of ITEMS.map((i) => i.id)) assert.equal(anyTab(actionFor(id, full("runs"))?.commands ?? []), false, id);
});

test("full pages: Settings still opens the dialog and a disabled item still does nothing", () => {
  assert.deepEqual(actionFor("settings", full()), { commands: [], overlay: { mod: "drover-config", kind: "dialog", width: 860, height: 620 } });
  assert.equal(actionFor("sources", full("agents", state(), (m) => m !== "drover-github")), null);
});

test("full pages: the active item is the shown page, not the active tab", () => {
  const tabs = state([["t1", "Runs", true]], [["t1", "drover-runs"]]);
  assert.equal(activeItem({ ...tabs, full: true, page: "page-wakeups" }), "wakeups");
  assert.equal(activeItem({ ...tabs, full: true, page: "page-agents" }), "agents", "the agents child highlights Agents, not the active tab's item");
  assert.equal(activeItem({ ...tabs, full: true, page: "page-artifacts" }), "artifacts", "the artifacts child highlights Artifacts");
  assert.equal(activeItem({ ...tabs, full: true }), null, "no page known: nothing highlighted");
  assert.equal(activeItem(tabs), "runs", "full off: today's rule");
  assert.deepEqual(items({ ...tabs, full: true, page: "page-projects" }, on).filter((i) => i.active).map((i) => i.id), ["projects"]);
});

test("full off keeps today's tab behaviour (the `full` and `page` inputs default to off)", () => {
  assert.deepEqual(actionFor("runs", { ...state(), enabled: on, full: false, page: "page-runs" }), { commands: [["tab.new", { name: "Runs", mod: "drover-runs" }]] });
  assert.deepEqual(actionFor("sources", { ...state(), enabled: on, full: false }), { commands: [["tab.new", { name: "Sources", mod: "drover-jira" }], ["pane.split", { direction: "right", mod: "drover-github" }]] });
});

test("the page children are page-<item id> one per non-config item (Agents first)", () => {
  assert.deepEqual(NAVLIB.PAGES, ["page-agents", "page-work", "page-runs", "page-sources", "page-projects", "page-wakeups", "page-artifacts", "page-squads"]);
  assert.equal(NAVLIB.PAGE_STACK, "pages");
  for (const i of ITEMS.filter((x) => x.kind !== "config")) assert.ok(NAVLIB.PAGES.includes(`page-${i.id}`), i.id);
});

// sidebarPlan({ page, last, hide, hidden, ours }): "hide" | "show" | null. `page` is the shown page ("agents"/null = none), `last` the page at the previous look (undefined = first look of this session).
const plan = (o) => NAVLIB.sidebarPlan({ page: null, last: null, hide: true, hidden: false, ours: false, ...o });

test("sidebarPlan: entering a page hides the left sidebar once when Hide agent list is on", () => {
  assert.equal(plan({ page: "runs", last: null }), "hide");
  assert.equal(plan({ page: "runs", last: "agents" }), "hide", "the agents child is not a page");
  assert.equal(plan({ page: "runs", last: "runs" }), null, "already looked at: the person may have restored it since");
  assert.equal(plan({ page: "wakeups", last: "runs" }), null, "page to page keeps the state");
  assert.equal(plan({ page: "runs", last: null, hide: false }), null, "toggle off: never hidden");
  assert.equal(plan({ page: "runs", last: null, hidden: true }), null, "already hidden");
});

test("sidebarPlan: leaving a page and the first look of a session show a hidden sidebar", () => {
  assert.equal(plan({ page: null, last: "runs", hidden: true }), "show", "leaving a page");
  assert.equal(plan({ page: "agents", last: "runs", hidden: true }), "show");
  assert.equal(plan({ page: null, last: undefined, hidden: true }), "show", "after a restart or a crash: never stranded hidden");
  assert.equal(plan({ page: null, last: undefined, hidden: false }), null);
  assert.equal(plan({ page: null, last: null, hidden: true }), null, "hidden by hand with no page: left alone");
});

test("sidebarPlan: Hide agent list switched off while on a page shows what this look hid, and only that", () => {
  assert.equal(plan({ page: "runs", last: "runs", hide: false, hidden: true, ours: true }), "show");
  assert.equal(plan({ page: "runs", last: "runs", hide: false, hidden: true, ours: false }), null);
});

test("sidebarPlan: the first look on a page (restart on a page) hides it when the toggle is on", () => {
  assert.equal(plan({ page: "runs", last: undefined }), "hide");
  assert.equal(plan({ page: "runs", last: undefined, hide: false, hidden: true }), null, "toggle off and hidden: not ours, left alone");
});

// ---- fix round 1: a switch of the active tab or space while a page is open leaves the page.
test("focusKey: the active space and its active tab; null when there is none", () => {
  const st = (spaceId, tabId) => [{ id: "s0", active: false, tabs: [{ id: "x", active: true }] }, { id: spaceId, active: true, tabs: [{ id: "a" }, { id: tabId, active: true }] }];
  assert.equal(NAVLIB.focusKey(st("s1", "t2")), "s1/t2");
  assert.notEqual(NAVLIB.focusKey(st("s1", "t2")), NAVLIB.focusKey(st("s1", "t3")), "another tab");
  assert.notEqual(NAVLIB.focusKey(st("s1", "t2")), NAVLIB.focusKey(st("s2", "t2")), "another space");
  assert.equal(NAVLIB.focusKey([]), null);
  assert.equal(NAVLIB.focusKey(undefined), null);
  assert.equal(NAVLIB.focusKey([{ id: "s", active: true, tabs: [] }]), null);
});

test("leavesPage: only a CHANGE of the focus key while a page is shown leaves it", () => {
  const l = (o) => NAVLIB.leavesPage({ page: "runs", last: "s/t1", now: "s/t2", ...o });
  assert.equal(l({}), true, "page open, tab changed");
  assert.equal(l({ now: "s/t1" }), false, "no change");
  assert.equal(l({ last: undefined }), false, "first look of a session: never leaves");
  assert.equal(l({ last: null }), false, "no key before: not a switch");
  assert.equal(l({ now: null }), false, "no key now");
  assert.equal(l({ page: null }), false, "no page");
  assert.equal(l({ page: "agents" }), false, "the agents child is not a page");
});

// ---- fix round 2: the focused terminal pane is part of the key; a pane the person did not choose never changes it.
const SP = [{ id: "s1", active: true, tabs: [{ id: "t1", active: false }, { id: "t2", active: true }] }];
const P = (pane, tab, focused, terminal = "t9") => ({ pane, tab, focused, terminal });

test("focusKey with panes: space/tab/pane of the focused terminal in the active tab", () => {
  assert.equal(NAVLIB.focusKey(SP, [P("pa", "t2", false), P("pb", "t2", true), P("pc", "t1", true)]), "s1/t2/pb", "another tab's focus does not count");
  assert.equal(NAVLIB.focusKey(SP, [P("pa", "t2", false)]), "s1/t2", "no focused terminal: no pane part");
  assert.equal(NAVLIB.focusKey(SP, [P("pm", "t2", true, null)]), "s1/t2", "a focused mod pane is not an agent: no pane part");
  assert.equal(NAVLIB.focusKey(SP, undefined), "s1/t2");
});

test("leavesPage with a pane: a different focused terminal leaves; an unknown pane on either side does not", () => {
  const l = (last, now) => NAVLIB.leavesPage({ page: "runs", last, now });
  assert.equal(l("s1/t1/pa", "s1/t1/pb"), true);
  assert.equal(l("s1/t1/pa", "s1/t1/pa"), false);
  assert.equal(l("s1/t1/pa", "s1/t1"), false, "focus went to a mod block: not a choice of agent");
  assert.equal(l("s1/t1", "s1/t1/pb"), false, "no pane known before");
  assert.equal(l("s1/t1/pa", "s1/t2/pb"), true);
});

test("nextFocus: the pane stays known while no terminal is focused, and resets with the tab", () => {
  assert.equal(NAVLIB.nextFocus("s1/t1/pa", "s1/t1"), "s1/t1/pa");
  assert.equal(NAVLIB.nextFocus("s1/t1/pa", "s1/t2"), "s1/t2");
  assert.equal(NAVLIB.nextFocus("s1/t1/pa", "s1/t1/pb"), "s1/t1/pb");
  assert.equal(NAVLIB.nextFocus("s1/t1/pa", null), "s1/t1/pa");
  assert.equal(NAVLIB.nextFocus(undefined, "s1/t1"), "s1/t1");
});
