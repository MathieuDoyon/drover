// T3 tabs (T-MXTFCOSXCVA): the T3-style bar behind Settings > Interface > "T3-style tabs" (drover-nav.t3_tabs, default off).
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const Tabs = (await import("../drover-t3-tabs/main.js")).default;
const Capsules = (await import("../drover-tabs/main.js")).default;
const Menu = (await import("../drover-t3-menu/main.js")).default;
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const IO = await import(new URL("../_lib/io.js", import.meta.url).href);

const tab = (id, index, active = false, status = null) => ({ id, index, name: id, active, status });
const ag = (address, tabId, status = "idle") => ({ address, tab: tabId, tab_name: tabId, title: `agent ${address}`, status, pane: `p-${address}`, seq: 1, program: { agent: true, name: "Claude Code" } });
const term = (address, parent = null, turn = 3) => ({ address, parent, turn, state: "live", status: "idle" });
const find = (n, id) => (n.id === id ? n : n.kids.map((k) => find(k, id)).find(Boolean) ?? null);

function boot({ on = true, tabs, agents = [], terminals = [], popup = false, props: extraProps = {}, layout = null, commands = [], state = {} } = {}) {
  C.resetCache(); for (const m of ["drover-tasks", "drover-tabs", "drover-nav"]) C.setSettings(m, {});
  IO.resetRemoteWriter();
  const props = popup ? { tab: "space-switch", target: { id: "s1" }, overlay: "ov", ...extraProps } : extraProps;
  const host = globalThis.__host = {
    props, notified: [], home: "/h", appHome: "/nowhere",
    state: { "drover.tasks": [], "drover.projects": [], "drover.runs": [], "drover.config": on ? { "drover-nav": { t3_tabs: true } } : {}, ...state },
    focused: { terminal: "t1", cwd: "/x", space: null },
    spaces: [{ id: "s1", name: "drover-herdr", active: true, tabs }], panes: popup ? agents.map((a) => ({ pane: a.pane, terminal: a.address, tab: a.tab })) : [], agents, terminals,
    layout: layout ?? { id: "root", type: "row", children: [{ id: "drover", hidden: false }] }, window: null, commands, settings: { zoom: 1 },
    ran: [], hcs: [], overlays: [], order: [],
    exec: async () => ({ code: 1, stdout: "", stderr: "" }), hc: async (a) => { host.hcs.push(a); return { code: 0, stdout: "", stderr: "" }; },
    readTextFile: async () => null, writeTextFile: async () => {}, watchFolder: async () => {},
    run: (n, a) => host.ran.push([n, a]), openOverlay: (o) => { host.overlays.push(o); return "ov"; }, closeOverlay() {}, setBadge: () => {}, setAgentOrder: (o) => host.order.push(o),
  };
  const timers = [], initNotes = [];
  const cx = { notify() { initNotes.push(1); }, stop_propagation() {}, spawn(f) { if (host.commands.length) f(cx); }, focus_handle: () => ({ focus() {}, is_focused: () => false }),
    timer: { every: (ms, f) => timers.push(f), after: () => ({ cancel() {} }) } };
  const v = new (popup ? Menu : (extraProps.part || !on) ? Capsules : Tabs)(); v.init({}, cx);
  const render = () => { globalThis.__rec = { ids: [], texts: [], svgs: [], inputs: [] }; try { const root = v.render(cx)[NODE]; return { root, ...globalThis.__rec }; } finally { globalThis.__rec = undefined; } };
  return { host, v, render, cx, timers, initNotes };
}
const clickOf = (r, id) => { const n = find(r.root, id); assert.ok(n, `${id} is drawn`); const f = n.args.on_click?.[0] ?? n.args.on_mouse_up?.[1]; assert.equal(typeof f, "function", `${id} has a click`); return f; };

const TABS = () => [tab("a", 1, true), tab("b", 2), tab("sub", 3), tab("sh", 4)];
const AGENTS = () => [ag("t1", "a", "working"), ag("t2", "b", "done"), ag("t3", "sub")];
const TERMS = () => [term("t1"), term("t2"), term("t3", "t1")];

test("toggle off (the default): today's capsule tabs, no breadcrumb, and no agent order is set", () => {
  const { render, host } = boot({ on: false, tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  const r = render();
  for (const id of ["tab-a", "tab-b", "tab-sub", "tab-sh", "tab-new", "tasks"]) assert.ok(r.ids.includes(id), id);
  assert.deepEqual(r.ids.filter((i) => /^crumb-|^t3tab-/.test(i)), []);
  assert.deepEqual(host.order, []);
});

test("toggle on: breadcrumb 'project / agent', the strip holds the sub-agent and the agent-less tab only; Tasks stays", () => {
  const { render } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  const r = render();
  assert.ok(r.ids.includes("crumb-project") && r.ids.includes("crumb-agent"));
  assert.ok(r.texts.includes("drover-herdr"));
  assert.ok(r.texts.includes("agent t1"));
  assert.deepEqual(r.ids.filter((i) => /^t3tab-(new|sh|sub|a|b)$/.test(i)).sort(), ["t3tab-new", "t3tab-sh", "t3tab-sub"]);
  assert.equal(r.ids.filter((i) => /^tab-[a-z]/.test(i) && i !== "tab-new").length, 0, "no capsule tabs");
  assert.ok(!r.ids.includes("tasks"), "TR1: the Tasks pill gives way to the Drover sidebar icon");
});

test("setAgentOrder follows the popover list, once per change", () => {
  const { render, host } = boot({ tabs: TABS(), agents: [ag("t9", "sub"), ag("t1", "a"), ag("t2", "b")], terminals: [] });
  render(); render();
  assert.deepEqual(host.order, [["t1", "t2", "t9"]]);
});

test("the project breadcrumb opens the switcher with New tab and the space's agents, each selecting its tab", () => {
  const { render, host, cx } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  clickOf(render(), "crumb-project")({}, cx);
  assert.equal(host.overlays.length, 1);
  assert.equal(host.overlays[0].mod, "drover-t3-menu");
  assert.equal(host.overlays[0].kind, "popup");
  assert.equal(host.overlays[0].props.tab, "space-switch");
  const pop = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), popup: true });
  const r = pop.render();
  assert.ok(r.texts.includes("New tab"));
  assert.deepEqual(r.ids.filter((i) => i.startsWith("space-item-")), ["space-item-t1", "space-item-t3", "space-item-t2"]);
  clickOf(r, "space-item-t2")({}, pop.cx);
  assert.deepEqual(pop.host.ran.slice(-2), [["tab.select", { id: "b" }], ["agent.focus", { terminal: "t2" }]], "its tab, then the agent itself (two agents can share a tab)");
  clickOf(r, "space-new-tab")({}, pop.cx);
  assert.deepEqual(pop.host.ran.at(-1), ["tab.new", { space: "s1" }]);
});

test("trap: closing the tab in view beside a Done agent selects the tab after it first, so the Done neighbour is never shown (stays Done)", () => {
  const { render, host } = boot({ tabs: [tab("a", 1, true), tab("b", 2), tab("c", 3)], agents: [ag("t2", "b", "done")], terminals: [term("t2", null, 5)] });
  const r = render();
  clickOf(r, "t3tab-a-close")({}, CX([]));
  assert.deepEqual(host.ran, [["tab.select", { id: "c" }], ["tab.close", { id: "a" }]]);
  assert.deepEqual(host.hcs, []);
});

test("trap: with only Done neighbours left, the shown one gets its unread back after the close (herdr.seen = turn - 1)", async () => {
  const { render, host } = boot({ tabs: [tab("a", 1, true), tab("b", 2)], agents: [ag("t2", "b", "done")], terminals: [term("t2", null, 5)] });
  clickOf(render(), "t3tab-a-close")({}, CX([]));
  assert.deepEqual(host.ran, [["tab.select", { id: "b" }], ["tab.close", { id: "a" }]]);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(host.hcs, [["label", "t2", "herdr.seen=4"]]);
});

test("toggle off: closing a tab is today's single tab.close, nothing selected by code", () => {
  const { render, host } = boot({ on: false, tabs: [tab("a", 1, true), tab("b", 2), tab("c", 3)], agents: [ag("t2", "b", "done")], terminals: [term("t2", null, 5)] });
  clickOf(render(), "close-a")({}, { stop_propagation() {} });
  assert.deepEqual(host.ran, [["tab.close", { id: "a" }]]);
});

test("the popup copy of the mod does not start the Dock badge writer or the needs cache", () => {
  const { host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), popup: true });
  assert.deepEqual(host.ran, []);
});

const CX = (after) => ({ stop_propagation() {}, notify() {}, timer: { every() {}, after: (ms, f) => after.push(f) } });
const tick = () => new Promise((r) => setImmediate(r));

test("unmounting the T3 header restores Herdr's agent order and does not close a tab", () => {
  const { v, host, render } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  render();
  v.close();
  assert.deepEqual(host.ran, []);
  assert.deepEqual(host.order.at(-1), []);
});

test("round 1 (2): in a tab with two agents the focused one is viewed; selecting an agent focuses that agent, not only its tab", () => {
  const two = [{ ...ag("t1", "a"), focused: false }, { ...ag("t2", "a"), focused: true }];
  const { render, host } = boot({ tabs: [tab("a", 1, true), tab("sh", 2)], agents: two, terminals: [term("t1"), term("t2")] });
  assert.ok(render().texts.includes("agent t2"));
  const pop = boot({ tabs: [tab("a", 1, true)], agents: two, terminals: [term("t1"), term("t2")], popup: true });
  clickOf(pop.render(), "space-item-t1")({}, pop.cx);
  assert.deepEqual(pop.host.ran, [["agent.focus", { terminal: "t1" }]], "same tab: no tab.select needed");
  assert.ok(host);
});

test("round 1 (3): ON -> OFF gives Herdr's agent order back, and ON publishes again", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  render();
  assert.deepEqual(host.order, [["t1", "t3", "t2"]]);
  host.state["drover.config"] = {}; render(); render();
  assert.deepEqual(host.order, [["t1", "t3", "t2"], []], "one reset, then quiet");
  host.state["drover.config"] = { "drover-nav": { t3_tabs: true } }; render();
  assert.deepEqual(host.order.at(-1), ["t1", "t3", "t2"]);
});

function payback(mut) {
  const after = [];
  const b = boot({ tabs: [tab("a", 1, true), tab("b", 2)], agents: [ag("t2", "b", "done")], terminals: [term("t2", null, 5)] });
  b.host.focused = { tab: "b", terminal: "t2", space: "s1" };
  clickOf(b.render(), "t3tab-a-close")({}, CX(after));
  assert.equal(after.length, 1, "one delayed repayment is scheduled");
  mut?.(b.host);
  return { ...b, fire: async () => { await tick(); after[0](); await tick(); } };
}
const labels = (h) => h.hcs.filter((a) => a[0] === "label");

test("round 1 (4): the delayed repayment writes only when Herdr marked it seen meanwhile, on the same turn, with the neighbour still shown", async () => {
  const ok = payback((h) => { h.agents = [ag("t2", "b", "idle")]; });
  await ok.fire();
  assert.equal(labels(ok.host).length, 2, "immediate + delayed");
  const newTurn = payback((h) => { h.agents = [ag("t2", "b", "idle")]; h.terminals = [term("t2", null, 6)]; });
  await newTurn.fire();
  assert.equal(labels(newTurn.host).length, 1, "a new turn: the old seen value is not written over it");
  const left = payback((h) => { h.agents = [ag("t2", "b", "idle")]; h.focused = { tab: "x", terminal: "t9", space: "s1" }; });
  await left.fire();
  assert.equal(labels(left.host).length, 1, "the person moved on: not a deliberate visit to undo");
  const still = payback();
  await still.fire();
  assert.equal(labels(still.host).length, 1, "still Done: nothing to give back");
  const gone = payback((h) => { h.agents = []; h.terminals = []; });
  await gone.fire();
  assert.equal(labels(gone.host).length, 1, "the agent is gone");
});

test("round 1 (4): a refused label write (non-zero code, or a rejection) is tried once more by the delayed callback, then dropped", async () => {
  for (const mode of ["code", "reject"]) {
    const after = [];
    const b = boot({ tabs: [tab("a", 1, true), tab("b", 2)], agents: [ag("t2", "b", "done")], terminals: [term("t2", null, 5)] });
    b.host.focused = { tab: "b", terminal: "t2", space: "s1" };
    b.host.hc = async (a) => { b.host.hcs.push(a); if (mode === "reject") throw new Error("no hc"); return { code: 1, stdout: "", stderr: "x" }; };
    clickOf(b.render(), "t3tab-a-close")({}, CX(after));
    await tick();
    b.host.agents = [ag("t2", "b", "idle")];
    after[0](); await tick();
    assert.equal(labels(b.host).length, 2, mode);
    assert.equal(after.length, 1, "no endless retry");
  }
});

test("round 1 (5): the strip scrolls, the + stays outside it, and the popup list scrolls", () => {
  const { render } = boot({ tabs: [tab("a", 1, true), ...Array.from({ length: 30 }, (_, i) => tab(`s${i}`, i + 2))], agents: [ag("t1", "a")], terminals: [term("t1")] });
  const r = render();
  const strip = find(r.root, "t3-strip");
  assert.ok(strip.calls.includes("on_scroll_wheel") && strip.calls.includes("overflow_hidden"), "the clipped strip scrolls using the wheel");
  assert.equal(find(strip, "t3tab-new"), null, "+ is not inside the scrolling part");
  assert.ok(r.ids.includes("t3tab-new"));
  const pop = boot({ tabs: [tab("a", 1, true)], agents: [ag("t1", "a")], terminals: [term("t1")], popup: true });
  const list = find(pop.render().root, "space-menu-list");
  assert.ok(list?.calls.includes("on_scroll_wheel"), "many agents scroll");
});

test("round 1 (6): the chevron, + and glyphs are house icon files, the project has its chip, and an inactive tab blends into the header", () => {
  const { render } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  const r = render();
  for (const f of ["chevron-down", "plus"]) assert.ok(r.svgs.includes(`mods/drover-t3-tabs/icons/${f}.svg`), f);
  assert.ok(r.ids.includes("crumb-chip"));
  assert.ok(!r.texts.includes("▾") && !r.texts.includes("+"), "no text glyphs left");
  assert.equal(find(r.root, "t3tab-sh").args.bg[0], r.root.args.bg[0], "an inactive tab has no contrasting fill");
  const pop = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), popup: true }).render();
  assert.ok(pop.svgs.includes("mods/drover-t3-menu/icons/plus.svg"));
});

test("round 2 (1): a deliberate pick (popup, strip) inside the repay window cancels the delayed seen write", async () => {
  for (const via of ["popup", "strip"]) {
    const after = [];
    const b = boot({ tabs: [tab("a", 1, true), tab("b", 2)], agents: [ag("t2", "b", "done")], terminals: [term("t2", null, 5)] });
    b.host.focused = { tab: "b", terminal: "t2", space: "s1" };
    clickOf(b.render(), "t3tab-a-close")({}, CX(after));
    await tick();
    assert.equal(labels(b.host).length, 1);
    if (via === "popup") {
      const pick = b.host.state;
      const pop = boot({ tabs: [tab("b", 1, true)], agents: [ag("t2", "b", "idle")], terminals: [term("t2", null, 5)], popup: true });
      pop.host.state = pick;
      clickOf(pop.render(), "space-item-t2")({}, pop.cx);
    } else {
      const tab = find(b.render().root, "t3tab-a");
      tab.args["on_mouse_down:left"][1]({}, b.cx);
      tab.args["on_mouse_up:left"][1]({}, b.cx);
    }
    globalThis.__host = b.host;
    b.host.agents = [ag("t2", "b", "idle")];
    after[0](); await tick();
    assert.equal(labels(b.host).length, 1, `${via}: the visit was on purpose, no seen=4 written over it`);
  }
});

test("round 2 (2): the terminal-cache timer uses the context the timer hands it, never the init one", () => {
  const { host, timers, initNotes, v } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  const f = timers.at(-1);
  const mine = { n: 0, notify() { this.n++; } };
  f(mine);
  assert.equal(mine.n, 0, "nothing changed: no repaint");
  host.terminals = [term("t1"), term("t2"), term("t3")]; // the sub-agent lost its parent
  f(mine);
  assert.equal(mine.n, 1, "the callback's own cx repaints");
  assert.equal(initNotes.length, 0, "init's cx is never used later");
  assert.ok(v);
});

test("round 2 (3): the house icons use the artboards' stroke 1.75", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["chevron-down", "plus", "terminal"]) {
    const svg = readFileSync(new URL(`../drover-t3-tabs/icons/${f}.svg`, import.meta.url), "utf8");
    assert.match(svg, /stroke-width="1\.75"/, f);
  }
});

// ---- TR1 (T-MXTPTXDVE4X): top right of the T3 bar ----
const dockLayout = (drover, panel) => ({ id: "root", type: "row", children: [{ id: "drover", hidden: !drover }, { id: "panel", hidden: !panel }] });
const ev = { stop_propagation() {}, notify() {}, spawn(f) { return f(ev); } };

test("TR1: the T3 bar's right end: the actions (sheet) icon, a divider, the Drover sidebar clipboard icon, the right column icon, in that order", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(true, false);
  const r = render();
  const right = ["t3-actions", "t3-right-divider", "t3-drover", "t3-column"];
  for (const id of right) assert.ok(r.ids.includes(id), id);
  assert.deepEqual(r.ids.filter((i) => right.includes(i)), right, "artboard order");
  assert.ok(r.svgs.some((p) => /clipboard-list\.svg$/.test(p)), "a distinct clipboard icon for the Drover sidebar");
  assert.ok(r.svgs.some((p) => /panel-right\.svg$/.test(p)), "panel-right for the right column");
  assert.ok(r.svgs.some((p) => /actions-sheet\.svg$/.test(p)), "the sheet icon for the actions menu");
  assert.equal(new Set(r.svgs.filter((p) => /(clipboard-list|panel-right|actions-sheet)\.svg$/.test(p))).size, 3, "three distinct icons");
  assert.ok(!r.ids.includes("tasks"));
});

test("TR2: actions popup row order matches artboard: machine, Open in Finder, saved actions, + Add action, divider, Review", () => {
  const pop = boot({
    tabs: TABS(), agents: AGENTS(), terminals: TERMS(),
    props: { part: "actions", overlay: "ov" },
    state: { "drover.space_actions": { "/work/x": [{ id: "a1", name: "Tests", command: "npm test" }] } },
  });
  pop.host.spaces[0].folder = "/work/x";
  pop.host.spaces[0].branch = "feat/tr2";
  const r = pop.render();
  const order = ["act-machine", "act-finder", "act-run-a1", "act-add", "act-divider", "act-review"];
  assert.deepEqual(r.ids.filter((i) => order.includes(i)), order, "artboard order");
  assert.ok(r.texts.includes("Add action") && r.texts.includes("Review") && r.texts.includes("Tests"));
  assert.ok(r.svgs.some((x) => /plus\.svg$/.test(x)), "plus icon on + Add action");
  assert.ok(r.svgs.some((x) => /chevron-right\.svg$/.test(x)), "right chevron on Review");
});

test("TR2: clicking a saved action runs its command in a new terminal tab in that space and closes the overlay; remove deletes it without running", () => {
  const pop = boot({
    tabs: TABS(), agents: AGENTS(), terminals: TERMS(),
    props: { part: "actions", overlay: "ov" },
    state: { "drover.space_actions": { "/work/x": [{ id: "a1", name: "Tests", command: "npm test" }, { id: "a2", name: "Lint", command: "npm run lint" }] } },
  });
  pop.host.spaces[0].folder = "/work/x";
  pop.host.closed = 0;
  pop.host.closeOverlay = () => { pop.host.closed++; };
  const r = pop.render();
  clickOf(r, "act-run-a1")({}, ev);
  assert.deepEqual(pop.host.ran.at(-1), ["tab.new", { name: "Tests", space: "s1", folder: "/work/x", argv: ["sh", "-c", "npm test"] }]);
  assert.equal(pop.host.closed, 1);
  pop.host.ran.length = 0;
  clickOf(pop.render(), "act-rm-a2")({}, ev);
  assert.deepEqual(pop.host.ran, [], "removing does not run the action");
  assert.deepEqual(pop.host.state["drover.space_actions"]["/work/x"].map((x) => x.id), ["a1"]);
});

test("TR2: + Add action opens inline form, validates, saves per space, and supports Cancel / Escape", () => {
  const pop = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
  pop.host.spaces[0].folder = "/work/x";
  clickOf(pop.render(), "act-add")({}, ev);
  let r = pop.render();
  assert.ok(r.ids.includes("act-add-form"), "inline add form shown");
  assert.equal(r.inputs.length, 2, "Name and Command inputs");
  // Empty submit -> validation error, nothing saved
  clickOf(r, "act-save")({}, ev);
  r = pop.render();
  assert.ok(r.ids.includes("act-form-error"), "validation error shown");
  assert.equal(pop.host.state["drover.space_actions"], undefined);
  // Fill and save -> persisted for /work/x
  r.inputs[0].set_value("Build");
  r.inputs[1].set_value("npm run build");
  clickOf(r, "act-save")({}, ev);
  r = pop.render();
  assert.ok(!r.ids.includes("act-add-form"), "form closes after save");
  assert.ok(r.texts.includes("Build"), "saved action appears in list");
  assert.equal(pop.host.state["drover.space_actions"]["/work/x"].length, 1);
  // Re-open and cancel via Cancel button
  clickOf(r, "act-add")({}, ev);
  assert.ok(pop.render().ids.includes("act-add-form"));
  clickOf(pop.render(), "act-cancel")({}, ev);
  assert.ok(!pop.render().ids.includes("act-add-form"));
  // Re-open and cancel via Escape key
  clickOf(pop.render(), "act-add")({}, ev);
  keyOf(pop.render(), "act-add-form", "escape");
  assert.ok(!pop.render().ids.includes("act-add-form"));
});

test("TR2: Review opens the right dock on Changes exclusively and closes the overlay; when panel is already open it switches to Changes", () => {
  const pop = boot({
    tabs: TABS(), agents: AGENTS(), terminals: TERMS(),
    props: { part: "actions", overlay: "ov" },
    layout: dockLayout(true, false),
  });
  pop.host.spaces[0].folder = "/work/x";
  pop.host.spaces[0].branch = "main";
  pop.host.closed = 0;
  pop.host.closeOverlay = () => { pop.host.closed++; };
  clickOf(pop.render(), "act-review")({}, ev);
  assert.deepEqual(pop.host.ran, [["layout.hide", { id: "drover" }], ["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]);
  assert.equal(pop.host.closed, 1);
  pop.host.ran.length = 0;
  pop.host.layout = dockLayout(false, true);
  keyOf(pop.render(), "act-review", "enter");
  assert.deepEqual(pop.host.ran, [["layout.select", { stack: "panel-body", child: "changes" }]]);
});

test("TR2: Review is disabled with a clear tip when the space has no git branch or right_column is off", () => {
  const noGit = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
  noGit.host.spaces[0].folder = "/tmp/plain";
  noGit.host.spaces[0].branch = null;
  const r1 = noGit.render();
  const rev1 = find(r1.root, "act-review");
  assert.ok(rev1 && !rev1.args.on_click, "disabled without git branch");
  assert.ok(r1.texts.some((x) => /no git/i.test(x)), "clear tip for no git branch");

  const off = boot({
    tabs: TABS(), agents: AGENTS(), terminals: TERMS(),
    props: { part: "actions", overlay: "ov" },
    state: { "drover.config": { "drover-nav": { t3_tabs: true, right_column: false } } },
  });
  off.host.spaces[0].branch = "main";
  const r2 = off.render();
  const rev2 = find(r2.root, "act-review");
  assert.ok(rev2 && !rev2.args.on_click, "disabled when right_column is off");
  assert.ok(r2.texts.some((x) => /right column off/i.test(x)), "clear tip when right_column is off");
});

test("TR1: the actions icon opens the actions popup of this mod (part actions)", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  clickOf(render(), "t3-actions")({}, ev);
  assert.equal(host.overlays.length, 1);
  assert.equal(host.overlays[0].mod, "drover-tabs");
  assert.equal(host.overlays[0].kind, "popup");
  assert.equal(host.overlays[0].props.part, "actions");
});

test("TR1: the actions popup names the machine (this Mac for the local one) and has Open in Finder, which opens the space folder", async () => {
  const mk = (machine) => {
    const p = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
    p.host.spaces[0].folder = "/work/x"; p.host.spaces[0].machine = machine;
    p.host.closeOverlay = () => {}; p.host.execs = [];
    p.host.exec = async (...a) => { p.host.execs.push(a); return { code: 0, stdout: "", stderr: "" }; };
    return p;
  };
  const local = mk(null);
  const r = local.render();
  assert.ok(r.texts.includes("this Mac") && r.texts.includes("Open in Finder"));
  await clickOf(r, "act-finder")({}, ev);
  assert.deepEqual(local.host.execs.at(-1).slice(0, 2), ["open", ["/work/x"]]);
  const remote = mk("build-box");
  const rr = remote.render();
  assert.ok(rr.texts.includes("build-box"));
  const n = find(rr.root, "act-finder");
  assert.ok(n && !n.args.on_click, "a remote machine's folder is not opened in this Mac's Finder");
});

test("TR1: the Drover sidebar icon opens it and closes the right column in one click; again closes it", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(false, true);
  clickOf(render(), "t3-drover")({}, ev);
  assert.deepEqual(host.ran, [["layout.hide", { id: "panel" }], ["layout.show", { id: "drover" }]]);
  host.ran.length = 0; host.layout = dockLayout(true, false);
  clickOf(render(), "t3-drover")({}, ev);
  assert.deepEqual(host.ran, [["layout.hide", { id: "drover" }]]);
});

test("TR1: the right column icon opens Files/Changes and closes the Drover sidebar; again closes it", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(true, false);
  clickOf(render(), "t3-column")({}, ev);
  assert.deepEqual(host.ran, [["layout.hide", { id: "drover" }], ["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }]]);
  host.ran.length = 0; host.layout = dockLayout(false, true);
  clickOf(render(), "t3-column")({}, ev);
  assert.deepEqual(host.ran, [["layout.hide", { id: "panel" }]]);
});

test("TR1: each icon shows its pressed state (aria-pressed look): only the open dock is on", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  const on = (r, id) => find(r.root, id).args.accessibility_label?.[0] ?? "";
  host.layout = dockLayout(true, false);
  let r = render();
  assert.match(on(r, "t3-drover"), /Drover sidebar.*on/i); assert.match(on(r, "t3-column"), /Files and changes.*off/i);
  assert.doesNotMatch(on(r, "t3-column"), /browser/i);
  host.layout = dockLayout(false, true);
  r = render();
  assert.match(on(r, "t3-drover"), /off/i); assert.match(on(r, "t3-column"), /Files and changes.*on/i);
});

test("TR1: Settings > Interface switches hide each button, live, and default ON", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(true, false);
  let r = render();
  assert.ok(r.ids.includes("t3-drover") && r.ids.includes("t3-column"), "default ON");
  host.state["drover.config"] = { "drover-nav": { t3_tabs: true, drover_sidebar_button: false } };
  r = render();
  assert.ok(!r.ids.includes("t3-drover") && r.ids.includes("t3-column") && r.ids.includes("t3-actions"));
  host.state["drover.config"] = { "drover-nav": { t3_tabs: true, right_column: false } };
  r = render();
  assert.ok(r.ids.includes("t3-drover") && !r.ids.includes("t3-column"));
});

test("TR1: the 1 s timer repairs a dock that shows both (a key opened the second) and a dock whose switch is off", () => {
  const { host, timers } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), layout: dockLayout(false, false) });
  const tick1 = () => { for (const f of timers) f({ notify() {} }); };
  host.layout = dockLayout(true, true);
  tick1();
  assert.deepEqual(host.ran, [["layout.hide", { id: "panel" }]], "nothing known: the Drover sidebar stays");
  host.ran.length = 0; host.layout = dockLayout(true, false);
  tick1();
  assert.deepEqual(host.ran, [], "settled: quiet");
  host.state["drover.config"] = { "drover-nav": { t3_tabs: true, drover_sidebar_button: false } };
  tick1();
  assert.deepEqual(host.ran, [["layout.hide", { id: "drover" }]]);
});

test("TR1: with T3 tabs off the capsule bar keeps its Tasks pill and the docks are not touched", () => {
  const { render, host, timers } = boot({ on: false, tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(true, true);
  const r = render();
  assert.ok(r.ids.includes("tasks") && !r.ids.includes("t3-drover"));
  for (const f of timers) f({ notify() {} });
  assert.deepEqual(host.ran, []);
});

// ---- TR1 fix round 1 ----
const keyOf = (r, id, key) => { const n = find(r.root, id); assert.ok(n, id); const f = n.args.on_key_down?.[0]; assert.equal(typeof f, "function", `${id} handles keys`); const c = { stop_propagation() {}, notify() {}, spawn(g) { return g(c); } }; return f({ key }, c); };

test("F2: a layout that shows both docks is normalized by the very first render (restored state, the cmd-alt-b layout.toggle), before any timer tick", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), layout: dockLayout(false, false) });
  host.layout = dockLayout(true, true);
  render();
  assert.deepEqual(host.ran, [["layout.hide", { id: "panel" }]]);
  host.ran.length = 0; host.layout = dockLayout(true, false);
  const r = render();
  assert.deepEqual(host.ran, [], "settled: no repeat");
  assert.ok(r.ids.includes("t3-drover"));
});

test("F2: the key opened the Drover sidebar over an open column: the column was the older dock, so it is the one closed (and the reverse)", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(false, true); render();       // the column is the dock
  host.layout = dockLayout(true, true); host.ran.length = 0; render();   // cmd-alt-b opened the sidebar
  assert.deepEqual(host.ran, [["layout.hide", { id: "panel" }]]);
  host.layout = dockLayout(true, false); render();
  host.layout = dockLayout(true, true); host.ran.length = 0; render();   // the column opened over the sidebar
  assert.deepEqual(host.ran, [["layout.hide", { id: "drover" }]]);
});

test("F2: first show after a restore (init) normalizes a both-open layout before the first render", () => {
  const host0 = { layout: dockLayout(true, true) };
  const b = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), layout: host0.layout });
  assert.deepEqual(b.host.ran, [["layout.hide", { id: "panel" }]]);
});

test("F2: the supported seam for a key: the commands drover-t3-tabs.dock-drover / dock-column run the same exclusive toggle at once", async () => {
  const cmds = ["dock-drover", "dock-column"];
  const b = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), commands: cmds.slice() });
  b.host.layout = dockLayout(false, true);
  await tick(); await tick();
  assert.deepEqual(b.host.ran.slice(0, 2), [["layout.hide", { id: "panel" }], ["layout.show", { id: "drover" }]]);
});

test("F3: the actions, Drover sidebar and right column controls are tab stops that Enter and Space activate", () => {
  const { render, host } = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS() });
  host.layout = dockLayout(true, false);
  const r = render();
  for (const id of ["t3-actions", "t3-drover", "t3-column"]) assert.equal(typeof find(r.root, id).args.tab_index?.[0], "number", `${id} is a tab stop`);
  keyOf(r, "t3-column", "enter");
  assert.deepEqual(host.ran, [["layout.hide", { id: "drover" }], ["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }]]);
  host.ran.length = 0; host.layout = dockLayout(false, true);
  keyOf(render(), "t3-column", "space");
  assert.deepEqual(host.ran, [["layout.hide", { id: "panel" }]]);
  host.ran.length = 0;
  keyOf(render(), "t3-actions", "enter");
  assert.equal(host.overlays.at(-1).props.part, "actions");
  host.ran.length = 0; keyOf(render(), "t3-drover", "x");
  assert.deepEqual(host.ran, [], "other keys do nothing");
});

test("F3: Open in Finder is a tab stop with Enter/Space; a failed open stays in the menu with the reason (no silent close)", async () => {
  const mk = (code) => {
    const p = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
    p.host.spaces[0].folder = "/work/x"; p.host.spaces[0].machine = null;
    p.host.closed = 0; p.host.closeOverlay = () => { p.host.closed++; };
    p.host.exec = async () => ({ code, stdout: "", stderr: "no such folder" });
    return p;
  };
  const ok = mk(0), r = ok.render();
  assert.equal(typeof find(r.root, "act-finder").args.tab_index?.[0], "number");
  await keyOf(r, "act-finder", "enter");
  assert.equal(ok.host.closed, 1, "closed after a good open");
  const bad = mk(1), br = bad.render();
  await keyOf(br, "act-finder", "space");
  assert.equal(bad.host.closed, 0, "stays open on failure");
  assert.ok(bad.render().texts.some((x) => /Could not open/.test(x)), "the menu says it failed");
});

test("F1: the right column has a Files / Changes selector block above its views, drawn by a copy of this mod", () => {
  const sel = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "panel-tabs" } });
  sel.host.layout = { id: "root", children: [{ id: "panel", hidden: false, children: [{ id: "panel-body", active: "changes", children: [] }] }] };
  const r = sel.render();
  assert.deepEqual(r.ids.filter((i) => i.startsWith("seg-")), ["seg-files", "seg-changes"]);
  assert.ok(r.texts.includes("Files") && r.texts.includes("Changes") && !r.texts.includes("Browser"), "Files and Changes only (no Browser)");
  clickOf(r, "seg-files")({}, { stop_propagation() {}, notify() {} });
  assert.deepEqual(sel.host.ran, [["layout.select", { stack: "panel-body", child: "files" }]]);
  keyOf(r, "seg-changes", "enter");
  assert.deepEqual(sel.host.ran.at(-1), ["layout.select", { stack: "panel-body", child: "changes" }]);
  assert.equal(typeof find(r.root, "seg-files").args.tab_index?.[0], "number");
});

test("owner call (2026-12-19): the Browser tab and browser-na part are removed", () => {
  const na = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "browser-na" } });
  const r = na.render();
  assert.ok(!r.ids.includes("browser-na"), "browser-na part is removed");
  assert.ok(!r.texts.some((x) => /browser/i.test(x)), "no browser notice text");
  const sel = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "panel-tabs" } });
  const sr = sel.render();
  assert.ok(!sr.ids.includes("seg-browser"), "no seg-browser tab");
  assert.ok(!sr.texts.includes("Browser"), "no Browser label");
});

// ---- TR1 fix round 2: the Finder open runs in cx.spawn; a failure repaints with the task's context, never the expired event one ----
test("R2 F3: Finder open runs in cx.spawn and a deferred failure repaints with the task context (the event context is expired by then)", async () => {
  const p = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
  p.host.spaces[0].folder = "/work/x"; p.host.spaces[0].machine = null;
  p.host.closeOverlay = () => {};
  let release; p.host.exec = () => new Promise((res) => { release = () => res({ code: 1, stdout: "", stderr: "no such folder" }); });
  const taskNotes = []; let expired = false, tasks = [];
  const task = { notify() { taskNotes.push(1); }, stop_propagation() {} };
  const event = { stop_propagation() {}, notify() { if (expired) throw new Error("stale context"); }, spawn(f) { const t = f(task); tasks.push(t); return t; } };
  const f = find(p.render().root, "act-finder").args.on_click[0];
  f({}, event);
  expired = true; // the handler returned: Herdr ends the event context
  assert.equal(tasks.length, 1, "the open runs in cx.spawn");
  release();
  await Promise.all(tasks);
  assert.deepEqual(taskNotes, [1], "the failure repaints with the task context");
  assert.ok(p.render().texts.some((x) => /Could not open/.test(x)));
  // the keyboard route does the same
  const k = find(p.render().root, "act-finder").args.on_key_down[0];
  tasks = []; expired = false; k({ key: "enter" }, event); expired = true; release(); await Promise.all(tasks);
  assert.equal(taskNotes.length, 2);
});

test("TR2 R1: close() releases actionName and actionCmd InputState handles", () => {
  const pop = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
  pop.host.spaces[0].folder = "/work/x";
  clickOf(pop.render(), "act-add")({}, ev);
  const r = pop.render();
  assert.equal(r.inputs.length, 2);
  assert.equal(typeof pop.v.close, "function", "Herdr View lifecycle hook is close(), not destroy()");
  pop.v.close();
  assert.equal(r.inputs[0].released, 1, "actionName released on close()");
  assert.equal(r.inputs[1].released, 1, "actionCmd released on close()");
});

test("TR2 R1: InputState submit flow (Enter on Name focuses Command; Enter on Command saves)", () => {
  const pop = boot({ tabs: TABS(), agents: AGENTS(), terminals: TERMS(), props: { part: "actions", overlay: "ov" } });
  pop.host.spaces[0].folder = "/work/x";
  clickOf(pop.render(), "act-add")({}, ev);
  const r = pop.render();
  const [nameIn, cmdIn] = r.inputs;
  nameIn.set_value("Check");
  nameIn.handlers.submit({}, ev);
  assert.equal(cmdIn.focused, 1, "Enter on Name focuses Command");
  cmdIn.set_value("npm run check");
  cmdIn.handlers.submit({}, ev);
  const after = pop.render();
  assert.ok(!after.ids.includes("act-add-form"), "form closes after Command submit");
  assert.ok(after.texts.includes("Check"));
  assert.equal(pop.host.state["drover.space_actions"]["/work/x"].length, 1);
});

test("TR2 R1: saved actions sit in a bounded scrollable container, remove button is keyboard-accessible, and + Add action uses 16px foreground plus icon", () => {
  const pop = boot({
    tabs: TABS(), agents: AGENTS(), terminals: TERMS(),
    props: { part: "actions", overlay: "ov" },
    state: { "drover.space_actions": { "/work/x": [{ id: "a1", name: "Tests", command: "npm test" }, { id: "a2", name: "Lint", command: "npm run lint" }] } },
  });
  pop.host.spaces[0].folder = "/work/x";
  pop.host.theme = new Proxy({}, { get: (_t, k) => String(k) });
  const r = pop.render();
  const list = find(r.root, "act-saved-list");
  assert.ok(list, "saved actions wrapped in act-saved-list");
  assert.equal(list.args.max_h?.[0], 240, "bounded max_h(240)");
  assert.ok(list.args.overflow_y_scroll || list.args.overflow_y_scrollbar, "scrollable container");
  const rm = find(r.root, "act-rm-a2");
  assert.equal(typeof rm.args.tab_index?.[0], "number", "act-rm-a2 is a tab stop");
  keyOf(r, "act-rm-a2", "enter");
  assert.deepEqual(pop.host.ran, [], "keyboard remove does not run tab.new");
  assert.deepEqual(pop.host.state["drover.space_actions"]["/work/x"].map((x) => x.id), ["a1"]);
  const addRow = find(r.root, "act-add");
  const plus = addRow.kids.find((k) => /plus\.svg$/.test(k.tag ?? "") || /plus\.svg$/.test(k.args.svg?.[0] ?? "") || k.args.size?.[0] === 16);
  assert.ok(plus && plus.args.size?.[0] === 16 && plus.args.text_color?.[0] === "foreground", "plus.svg is 16px in t.foreground");
});

// ---- T-MXWC4G0Q985: the upgrade heal, wired into the visible tab bar (hidden blocks never start, so Room/Tasks cannot heal themselves) ----
const upgradeTree = ({ room = true, tasks = true, needs = null } = {}) => ({ id: "root", type: "row", children: [
  { id: "drover", hidden: false, children: [
    { id: "drover-room", type: "block", hidden: room }, { id: "drover-tasks", type: "block", hidden: tasks },
    ...(needs === null ? [] : [{ id: "drover-needs", type: "block", hidden: needs }])] },
]});
const SHOWS = [["layout.show", { id: "drover-room" }], ["layout.show", { id: "drover-tasks" }]];
const tickAll = (timers) => { for (const f of timers) f({ notify() {} }); };

for (const [mode, on] of [["capsule", false], ["t3", true]]) {
  test(`${mode} bar: the persisted Needs-page clicks (both children hidden, no Needs block) are healed at init and the dock is never empty`, () => {
    const { host, timers } = boot({ on, tabs: TABS(), agents: AGENTS(), terminals: TERMS(), layout: upgradeTree() });
    const atInit = host.ran.filter(([c]) => c === "layout.show");
    host.ran.length = 0;
    tickAll(timers);
    const healed = host.ran.filter(([c, a]) => c === "layout.show" && /^drover-(room|tasks)$/.test(a.id));
    assert.ok(atInit.length + healed.length >= 2, "the heal ran at init or on the timer");
    assert.deepEqual([...new Set([...atInit, ...healed].map(([, a]) => a.id))].sort(), ["drover-room", "drover-tasks"]);
    assert.ok(!host.ran.some(([c, a]) => c === "layout.show" && a.id === "drover"), "the column itself is never shown: the owner's cmd-alt-b hide is respected");
    tickAll(timers); // the state in the fake host is static, but the command stream must be conditional, not a loop
  });

  test(`${mode} bar: no heal when one child is visible, or in a compatibility layout that still has the Needs block`, () => {
    for (const layout of [upgradeTree({ room: true, tasks: false }), upgradeTree({ room: false, tasks: true }), upgradeTree({ needs: false }), upgradeTree({ needs: true })]) {
      const { host, timers } = boot({ on, tabs: TABS(), agents: AGENTS(), terminals: TERMS(), layout });
      tickAll(timers);
      assert.deepEqual(host.ran.filter(([c, a]) => c === "layout.show" && /^drover-(room|tasks)$/.test(a?.id ?? "")), [], JSON.stringify(layout.children[0].children.map((c) => [c.id, c.hidden])));
    }
  });
}
