// FP1: the drover-nav view with full pages. A click selects a stack child (never a tab); the same mod keeps the left sidebar
// from being stranded: it hides it on a page (when asked), shows it on leaving and at every start, and draws a restore control while it is hidden, except on Artifacts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const Nav = (await import(new URL("../drover-nav/main.js", import.meta.url).href)).default;
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const IO = await import(new URL("../_lib/io.js", import.meta.url).href);
const { ITEMS } = await import(new URL("../_lib/nav.js", import.meta.url).href);

const MODS = [...new Set([...ITEMS.flatMap((i) => i.mods), "drover-nav"])];
const tree = ({ hidden = false, active = "page-agents" } = {}) => ({ id: "root", type: "row", children: [
  { id: "sidebar", type: "column", hidden, children: [] },
  { id: "work", type: "column", children: [{ id: "work-body", type: "row", children: [{ id: "pages", type: "stack", active, children: [] }, { id: "drover", type: "column", children: [] }] }] },
] });
const nodeOf = (n, id) => (n.id === id ? n : (n.children ?? []).map((c) => nodeOf(c, id)).find(Boolean));

// The fake window applies the layout commands to its tree, like the app does.
const spacesAt = (tab, space = "s1") => [{ id: space, active: true, tabs: [{ id: "t1", active: tab === "t1" }, { id: "t2", active: tab === "t2" }] }];

// cold: nothing pre-seeded for drover-nav (its mod.json layer loads in init, like a fresh start); `inherited` is that mod.json `settings`.
function setup({ config = {}, hidden = false, active = "page-agents", layout = tree({ hidden, active }), cold = false, inherited = {}, panes = [], gate = null } = {}) {
  C.resetCache(); for (const m of MODS) if (!(cold && m === "drover-nav")) C.setSettings(m, {});
  IO.resetRemoteWriter();
  const runs = [], timers = [];
  const host = {
    props: {}, notified: [], home: "/h", appHome: "/nowhere", state: { "drover.config": { "drover-nav": config }, "drover.tasks": [], "drover.projects": [], "drover.runs": [] },
    focused: { terminal: "t1", cwd: "/x", space: null }, spaces: spacesAt("t1"), panes, layout,
    theme: new Proxy({}, { get: (_t, k) => String(k) }),
    exec: async () => ({ code: 1, stdout: "", stderr: "" }), hc: async () => ({ code: 1, stdout: "", stderr: "" }),
    readTextFile: async (path) => { if (!path.endsWith("/mods/drover-nav/mod.json")) return null; if (gate) await gate; return JSON.stringify({ settings: inherited }); }, writeTextFile: async () => {}, watchFolder: async () => {},
    run: (cmd, args) => {
      runs.push([cmd, args]);
      const t = host.layout && nodeOf(host.layout, args?.id ?? args?.stack);
      if (cmd === "layout.hide" && t) t.hidden = true;
      if (cmd === "layout.show" && t) t.hidden = false;
      if (cmd === "layout.select" && t) t.active = args.child;
    },
    openOverlay: () => "ov",
  };
  Object.defineProperty(host, "agents", { get() { return []; } });
  Object.defineProperty(host, "terminals", { get() { return []; } });
  globalThis.__host = host;
  const pending = [];
  const cx = { notify() {}, stop_propagation() {}, spawn(f) { pending.push(f(cx)); }, focus_handle: () => ({ focus() {} }), timer: { every(ms, f) { timers.push(f); }, after() {} } };
  const v = new Nav(); v.init({}, cx);
  const tick = () => { for (const f of timers) f(cx); };
  return { v, cx, runs, host, tick, settled: () => Promise.all(pending), calls: () => runs.map((r) => r[0]) };
}
const rec = (s) => { globalThis.__rec = { ids: [], texts: [], svgs: [] }; try { const root = s.v.render(s.cx); return { root: root[NODE], ...globalThis.__rec }; } finally { globalThis.__rec = undefined; } };
const find = (n, id) => (n.id === id ? n : n.kids.map((k) => find(k, id)).find(Boolean));
const click = (s, id) => find(rec(s).root, id).args.on_click[0](null, s.cx);

test("defaults: Full pages and Hide agent list on pages are both on", () => {
  const s = setup();
  click(s, "nav-runs");
  assert.deepEqual(s.runs[0], ["layout.select", { stack: "pages", child: "page-runs" }], "a click selects the stack child, no tab.new");
  assert.deepEqual(s.runs.slice(1), [["layout.hide", { id: "sidebar" }]], "and Hide agent list (on by default) hides the left sidebar at once");
});

test("a click opens no tab and splits no pane, for every item, in any state", () => {
  const s = setup();
  for (const id of ["work", "runs", "sources", "projects", "wakeups", "squads"]) { click(s, `nav-${id}`); s.tick(); }
  assert.deepEqual(s.calls().filter((c) => c.startsWith("tab.") || c.startsWith("pane.")), []);
});

test("Full pages off: a click opens a tab as before, and the sidebar is never touched", () => {
  const s = setup({ config: { full_pages: false } });
  click(s, "nav-runs"); s.tick();
  assert.deepEqual(s.runs, [["tab.new", { name: "Runs", mod: "drover-runs" }]]);
});

test("entering a page hides the sidebar once; leaving shows it again", () => {
  const s = setup();
  s.tick();
  assert.deepEqual(s.runs, [], "no page, sidebar shown: nothing to do");
  click(s, "nav-runs"); s.tick();
  assert.deepEqual(s.runs.at(-1), ["layout.hide", { id: "sidebar" }]);
  const n = s.runs.length; s.tick(); s.tick();
  assert.equal(s.runs.length, n, "the compare guard: no repeat on later ticks");
  click(s, "nav-runs"); s.tick(); // the same item again returns to the agents
  assert.deepEqual(s.runs.slice(-2), [["layout.select", { stack: "pages", child: "page-agents" }], ["layout.show", { id: "sidebar" }]]);
});

test("Hide agent list off: a page leaves the sidebar alone", () => {
  const s = setup({ config: { hide_agent_list: false } });
  click(s, "nav-runs"); s.tick();
  assert.ok(!s.calls().includes("layout.hide"));
});

test("a sidebar the person restored on a page stays shown (no fight on the next tick)", () => {
  const s = setup();
  click(s, "nav-runs"); s.tick();
  click(s, "nav-restore");
  s.tick(); s.tick();
  assert.equal(nodeOf(s.host.layout, "sidebar").hidden, false);
});

test("a start never leaves the sidebar hidden: with no page shown, the first look shows it", () => {
  const s = setup({ hidden: true });
  s.tick();
  assert.deepEqual(s.runs, [["layout.show", { id: "sidebar" }]]);
});

test("on Runs, the restore control is drawn only while the sidebar is hidden", () => {
  assert.ok(!rec(setup({ hidden: false })).ids.includes("nav-restore"));
  const hiddenOnPage = setup({ hidden: true, active: "page-runs" });
  hiddenOnPage.tick(); // the first look on a page with the sidebar already hidden leaves it alone
  assert.deepEqual(hiddenOnPage.runs, []);
  assert.ok(rec(hiddenOnPage).ids.includes("nav-restore"));
  click(hiddenOnPage, "nav-restore");
  assert.deepEqual(hiddenOnPage.runs, [["layout.show", { id: "sidebar" }]]);
});

test("the hidden sidebar has no restore control on Artifacts, but does on Runs", () => {
  const s = setup();
  click(s, "nav-artifacts");
  assert.equal(nodeOf(s.host.layout, "sidebar").hidden, true);
  assert.ok(!rec(s).ids.includes("nav-restore"));

  click(s, "nav-runs");
  assert.equal(nodeOf(s.host.layout, "sidebar").hidden, true);
  assert.ok(rec(s).ids.includes("nav-restore"));
});

test("a layout with no pages stack (another layout) gets no commands and no restore control", () => {
  const s = setup({ layout: { id: "root", type: "row", children: [] } });
  click(s, "nav-runs"); s.tick();
  assert.ok(!s.calls().includes("layout.hide"));
  assert.ok(!rec(s).ids.includes("nav-restore"));
});

test("an Agents entry leaves the page (full pages only)", () => {
  const s = setup({ active: "page-runs" });
  click(s, "nav-agents");
  assert.deepEqual(s.runs, [["layout.select", { stack: "pages", child: "page-agents" }]]);
  assert.ok(!rec(setup({ config: { full_pages: false } })).ids.includes("nav-agents"));
});

// ---- fix round 1 (review-1): a tab or agent switch leaves the open page; the inherited mod.json settings are loaded.
const pageOpen = (o) => setup({ hidden: true, active: "page-runs", ...o });
const leaves = (s) => s.runs.filter((r) => r[0] === "layout.select" && r[1].child === "page-agents");

test("a page is open and the active tab changes: the next look selects page-agents and shows the sidebar", () => {
  const s = pageOpen();
  s.tick(); // first look: records the tab, the page stays
  assert.deepEqual(leaves(s), []);
  s.host.spaces = spacesAt("t2");
  s.tick();
  assert.equal(leaves(s).length, 1);
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-agents");
  assert.equal(nodeOf(s.host.layout, "sidebar").hidden, false, "leaving a page shows the sidebar");
  s.tick(); s.tick();
  assert.equal(leaves(s).length, 1, "the compare guard: no repeat, no loop");
});

test("a switch of the active space leaves the page too", () => {
  const s = pageOpen();
  s.tick();
  s.host.spaces = spacesAt("t1", "s2");
  s.tick();
  assert.equal(leaves(s).length, 1);
});

test("no change of tab: a page stays open across any number of looks", () => {
  const s = pageOpen();
  for (let i = 0; i < 5; i++) s.tick();
  assert.deepEqual(leaves(s), []);
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-runs");
});

test("a start with a page already open does not leave it (the first look only records the tab)", () => {
  const s = pageOpen();
  s.tick();
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-runs");
});

test("the page's own entry does not cancel itself: click a page, then look, then look again", () => {
  const s = setup();
  s.tick();
  click(s, "nav-runs"); s.tick(); s.tick();
  assert.deepEqual(leaves(s), []);
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-runs");
  click(s, "nav-wakeups"); s.tick();
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-wakeups", "page to page: still open");
});

test("a tab change with no page open does nothing", () => {
  const s = setup();
  s.tick(); s.host.spaces = spacesAt("t2"); s.tick();
  assert.deepEqual(s.runs, []);
});

test("a tab change while Full pages is off does not run a second select", () => {
  const s = pageOpen({ config: { full_pages: false } });
  s.tick(); s.host.spaces = spacesAt("t2"); s.tick();
  assert.equal(leaves(s).length, 1, "one select: the Full-pages-off return, not one per rule");
});

test("cold init: the inherited mod.json settings (full_pages and hide_agent_list false) apply when no shared override exists", async () => {
  const s = setup({ cold: true, inherited: { full_pages: false, hide_agent_list: false }, config: {} });
  s.host.state["drover.config"] = {};
  await s.settled();
  click(s, "nav-runs");
  assert.deepEqual(s.runs, [["tab.new", { name: "Runs", mod: "drover-runs" }]], "inherited full_pages false: today's tabs");
});

test("cold init: inherited hide_agent_list false leaves the sidebar alone on a page; a shared override still wins", async () => {
  const s = setup({ cold: true, inherited: { hide_agent_list: false }, config: {} });
  s.host.state["drover.config"] = {};
  await s.settled();
  click(s, "nav-runs"); s.tick();
  assert.ok(!s.calls().includes("layout.hide"));
  const o = setup({ cold: true, inherited: { full_pages: false }, config: { full_pages: true } });
  await o.settled();
  click(o, "nav-runs");
  assert.equal(o.runs[0][0], "layout.select", "the person's override beats mod.json");
});

// ---- fix round 2
const term = (pane, focused, tab = "t1") => ({ pane, tab, focused, terminal: `x${pane}` });

test("a switch to another agent in the SAME tab leaves the page", () => {
  const s = pageOpen({ panes: [term("pa", true), term("pb", false)] });
  s.tick();
  s.host.panes = [term("pa", false), term("pb", true)];
  s.tick();
  assert.equal(leaves(s).length, 1);
});

test("focus moving into a mod block or a mod pane does not leave the page", () => {
  const s = pageOpen({ panes: [term("pa", true)] });
  s.tick();
  s.host.panes = [term("pa", false), { pane: "pm", tab: "t1", focused: true, terminal: null, mod: "drover-runs" }];
  s.tick(); s.tick();
  assert.deepEqual(leaves(s), []);
  s.host.panes = [term("pa", true)]; // and back to the same agent
  s.tick();
  assert.deepEqual(leaves(s), []);
});

test("a tab switch just before a nav click does not cancel the click (the click refreshes the baseline)", () => {
  const s = setup();
  s.tick(); // baseline s1/t1
  s.host.spaces = spacesAt("t2"); // the switch, before the next look
  click(s, "nav-runs"); // the click selects the page and looks at once
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-runs");
  s.tick(); s.tick();
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-runs", "later looks keep it");
  assert.deepEqual(leaves(s), []);
});

test("an agent switch just before a nav click does not cancel the click either", () => {
  const s = setup({ panes: [term("pa", true), term("pb", false)] });
  s.tick();
  s.host.panes = [term("pa", false), term("pb", true)];
  click(s, "nav-wakeups");
  s.tick();
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-wakeups");
});

test("ready guard: while drover-nav's own settings are still loading, a look hides nothing and a click does nothing; loaded OFF, still nothing hides", async () => {
  let open; const gate = new Promise((r) => { open = r; });
  const s = setup({ cold: true, inherited: { full_pages: false, hide_agent_list: false }, active: "page-runs", gate });
  s.host.state["drover.config"] = {};
  s.tick(); s.tick();
  assert.deepEqual(s.runs, [], "pending: no hide, no select");
  click(s, "nav-work");
  assert.deepEqual(s.runs, [], "pending: a click opens neither a page nor a tab");
  open(); await s.settled();
  s.tick();
  assert.ok(!s.calls().includes("layout.hide"), "loaded OFF: the sidebar is never hidden");
  assert.equal(nodeOf(s.host.layout, "pages").active, "page-agents", "Full pages OFF: back to the agents");
});

test("ready guard: a shared override for both settings decides at once, without the mod.json layer", () => {
  const gate = new Promise(() => {});
  const s = setup({ cold: true, gate, config: { full_pages: true, hide_agent_list: true } });
  s.tick();
  click(s, "nav-runs");
  assert.equal(s.runs[0]?.[0], "layout.select");
});

// ---- fix round 3
test("ready guard: a malformed saved override counts as absent (it falls back to the default, so it must wait for the settings layer)", async () => {
  for (const bad of [{ full_pages: null, hide_agent_list: "false" }, { full_pages: true, hide_agent_list: 1 }, { full_pages: "yes", hide_agent_list: true }]) {
    let open; const gate = new Promise((r) => { open = r; });
    const s = setup({ cold: true, inherited: { full_pages: false, hide_agent_list: false }, active: "page-runs", gate });
    s.host.state["drover.config"] = { "drover-nav": bad };
    s.tick(); s.tick(); click(s, "nav-work");
    assert.deepEqual(s.runs, [], `pending, ${JSON.stringify(bad)}: no hide, no select, no click`);
    open(); await s.settled();
    s.tick();
    assert.ok(!s.calls().includes("layout.hide"), "loaded: the sidebar was never hidden");
  }
});

test("the Agents entry has the active style when no page is shown, and not on a page", () => {
  const styled = (s) => find(rec(s).root, "nav-agents").calls.includes("bg");
  assert.equal(styled(setup()), true, "agents shown: active");
  assert.equal(styled(setup({ active: "page-runs" })), false, "a page shown: Agents is not active");
});

// ---- FP2: Agents at the top (with a separator), Artifacts after Wakeups, the highlight follows the stack child
const order = (s) => rec(s).ids.filter((i) => /^nav-(?!root|clock)|^nav-sep$/.test(i));

test("full pages: Agents first, a separator, Work to Wakeups, Artifacts, then Squads and Settings at the bottom", () => {
  assert.deepEqual(order(setup()), ["nav-agents", "nav-sep", "nav-work", "nav-runs", "nav-sources", "nav-projects", "nav-wakeups", "nav-artifacts", "nav-squads", "nav-settings"]);
});

test("full pages off: no Agents, no separator, no Artifacts (tabs behave as before)", () => {
  assert.deepEqual(order(setup({ config: { full_pages: false } })), ["nav-work", "nav-runs", "nav-sources", "nav-projects", "nav-wakeups", "nav-squads", "nav-settings"]);
});

test("Artifacts opens the page-artifacts child, and the second click returns to the agents", () => {
  const s = setup();
  click(s, "nav-artifacts");
  assert.deepEqual(s.runs[0], ["layout.select", { stack: "pages", child: "page-artifacts" }]);
  s.tick();
  click(s, "nav-artifacts");
  assert.deepEqual(s.runs.filter((r) => r[0] === "layout.select").at(-1), ["layout.select", { stack: "pages", child: "page-agents" }]);
});

test("exactly the entry of the shown stack child has the raised pill, whatever tab is open", () => {
  const raised = (s) => ITEMS.map((i) => i.id).filter((id) => find(rec(s).root, `nav-${id}`)?.calls.includes("bg"));
  const tab = [{ tab: "t1", mod: "drover-runs", focused: true }]; // the active tab shows Runs
  assert.deepEqual(raised(setup({ active: "page-agents", panes: tab })), ["agents"], "agents child: Agents, not Runs");
  assert.deepEqual(raised(setup({ active: "page-artifacts", panes: tab })), ["artifacts"]);
  assert.deepEqual(raised(setup({ active: "page-wakeups", panes: tab })), ["wakeups"]);
});

test("Agents returns to the agents child from a page and leaves the tab alone", () => {
  const s = setup({ active: "page-artifacts" });
  click(s, "nav-agents");
  assert.deepEqual(s.runs, [["layout.select", { stack: "pages", child: "page-agents" }]]);
});

test("the list-restore entry draws the list icon", () => {
  assert.ok(rec(setup({ hidden: true, active: "page-runs" })).svgs.includes("mods/drover-nav/icons/list.svg"));
});

test("Agents stays the first entry whether the left sidebar is hidden or shown; List sits after the page items, above the bottom zone", () => {
  const top = ["nav-agents", "nav-sep", "nav-work", "nav-runs", "nav-sources", "nav-projects", "nav-wakeups", "nav-artifacts"];
  assert.deepEqual(order(setup({ hidden: false })), [...top, "nav-squads", "nav-settings"]);
  assert.deepEqual(order(setup({ hidden: true, active: "page-runs" })), [...top, "nav-restore", "nav-squads", "nav-settings"]);
});
