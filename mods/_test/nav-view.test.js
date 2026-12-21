// S1 (#145): the drover-nav view through a fake host. It holds no state of its own: it reads spaces()/panes() in render,
// and a click runs what _lib/nav.js returns. Render reads memory only; no focus change or clock tick starts an agent or answers an ask.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const Nav = (await import(new URL("../drover-nav/main.js", import.meta.url).href)).default;
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const IO = await import(new URL("../_lib/io.js", import.meta.url).href);
const { ITEMS } = await import(new URL("../_lib/nav.js", import.meta.url).href);

const P = { id: "P-1", name: "Alpha", repos: [], folders: [], branch: "main" };
// odd cards are in progress with a gone agent (Needs you): n cards give ceil(n/2).
const card = (i) => ({ id: `T-${i}`, title: `card ${i}`, column: "doing", priority: "P2", tags: [], created: i, updated: i, project: P.id, archived: false, agent: i % 2 ? `t${100 + i}` : null, run: null, notes: [], desc: "", assignee: null, source: null });
const cards = (n) => Array.from({ length: n }, (_, i) => card(i + 1));
const NAV_MODS = [...new Set([...ITEMS.flatMap((i) => i.mods), "drover-tasks", "drover-needs", "drover-nav"])];
const SIDE = ["exec", "hc", "read", "write", "watch", "every", "spawn", "set", "terminals", "agents"];
const off = (...mods) => ({ "drover.config": Object.fromEntries(mods.map((m) => [m, { enabled: false }])) });

function setup({ tasks = cards(3), shared = {}, spaces = [], panes = [], ready = true, View = Nav } = {}) {
  C.resetCache(); if (ready) for (const m of NAV_MODS) C.setSettings(m, {});
  IO.resetRemoteWriter();
  const calls = Object.fromEntries([...SIDE, "notified"].map((k) => [k, 0]));
  const raw = { "drover.tasks": tasks, "drover.projects": [P], "drover.runs": [], ...shared };
  raw["drover.config"] = { ...raw["drover.config"], "drover-nav": { full_pages: false, ...raw["drover.config"]?.["drover-nav"] } }; // these tests cover the tab behaviour (Full pages off); nav-pages.test.js covers the pages
  const runs = [], overlays = [];
  const host = {
    props: {}, notified: [], home: "/h", appHome: "/nowhere", state: new Proxy(raw, { set(o, k, v) { calls.set++; o[k] = v; return true; } }),
    focused: { terminal: "t1", cwd: "/x", space: null }, spaces, panes, layout: { id: "root", type: "row", children: [] },
    theme: new Proxy({}, { get: (_t, k) => String(k) }),
    exec: async () => { calls.exec++; return { code: 1, stdout: "", stderr: "" }; }, hc: async () => { calls.hc++; return { code: 1, stdout: "", stderr: "" }; },
    readTextFile: async () => { calls.read++; return null; }, writeTextFile: async () => { calls.write++; }, watchFolder: async () => { calls.watch++; },
    run: (...a) => { runs.push(a); }, openOverlay: (o) => { overlays.push(o); return "ov"; },
  };
  Object.defineProperty(host, "agents", { get() { calls.agents++; return []; } });
  Object.defineProperty(host, "terminals", { get() { calls.terminals++; return []; } });
  globalThis.__host = host;
  const timers = [];
  const cx = { notify() { calls.notified++; }, stop_propagation() {}, spawn() { calls.spawn++; }, focus_handle: () => ({ focus() {} }),
    timer: { every(ms, f) { calls.every++; timers.push({ ms, f }); }, after() { calls.every++; } } };
  const v = new View(); v.init({}, cx);
  return { v, cx, raw, calls, runs, overlays, timers, host, tick: () => { for (const x of timers) x.f(cx); } };
}
const rec = (s) => { globalThis.__rec = { ids: [], texts: [], svgs: [] }; try { const root = s.v.render(s.cx); return { root: root[NODE], ...globalThis.__rec }; } finally { globalThis.__rec = undefined; } };
const find = (n, id) => (n.id === id ? n : n.kids.map((k) => find(k, id)).find(Boolean));
const click = (s, id) => find(rec(s).root, id).args.on_click[0](null, s.cx);
const tabIn = (mod, name = "x") => ({ spaces: [{ active: true, tabs: [{ id: "t1", name, active: true }] }], panes: [{ tab: "t1", mod }] });

test("renders Work, Runs, Sources, Projects, Wakeups, then Squads, Drover and the clock at the bottom", () => {
  const r = rec(setup());
  assert.deepEqual(r.ids.filter((i) => /^nav-(?!root|badge|clock)/.test(i)), ["nav-work", "nav-runs", "nav-sources", "nav-projects", "nav-wakeups", "nav-squads", "nav-settings"]);
  assert.equal(r.ids.at(-1), "nav-clock", "the clock is last");
  for (const label of ["Work", "Runs", "Sources", "Projects", "Wakeups", "Squads", "Drover"]) assert.ok(r.texts.includes(label), label);
  assert.ok(!r.texts.includes("Changes"), "no Changes item (S6 owns it)");
  assert.ok(!r.texts.includes("Needs you") && !r.ids.includes("nav-needs") && !r.ids.includes("nav-badge"), "no Needs you item or badge: needs attention is the t3 inbox's, not the nav's");
});

test("a click runs the commands the item generates from the live spaces and panes", () => {
  const s = setup();
  click(s, "nav-projects");
  assert.deepEqual(s.runs, [["tab.new", { name: "Projects", mod: "drover-projects" }]]);
  s.runs.length = 0;
  click(s, "nav-work");
  assert.deepEqual(s.runs, [["tab.new", { name: "Work", mod: "drover-board" }]], "Work is Board alone: no split");
  s.runs.length = 0;
  click(s, "nav-runs");
  assert.deepEqual(s.runs, [["tab.new", { name: "Runs", mod: "drover-runs" }]], "Runs is drover-runs alone");
  s.runs.length = 0;
  click(s, "nav-squads");
  assert.deepEqual(s.runs, [["tab.new", { name: "Squads", mod: "drover-agents" }]], "Squads is drover-agents alone");
  s.runs.length = 0;
  click(s, "nav-sources");
  assert.deepEqual(s.runs, [["tab.new", { name: "Sources", mod: "drover-jira" }], ["pane.split", { direction: "right", mod: "drover-github" }]], "Sources stays a preset");
  const open = setup(tabIn("drover-wakeups", "Wakeups"));
  click(open, "nav-wakeups");
  assert.deepEqual(open.runs, [["tab.select", { id: "t1" }]], "an open screen is selected, not opened twice");
});

test("Settings opens the Config dialog and runs no command", () => {
  const s = setup();
  click(s, "nav-settings");
  assert.deepEqual(s.overlays, [{ mod: "drover-config", kind: "dialog", width: 860, height: 620 }]);
  assert.deepEqual(s.runs, []);
});

test("the active item follows the active tab; an unknown tab leaves none active", () => {
  const active = (s) => ITEMS.filter((i) => i.kind !== "page").map((i) => i.id).filter((id) => find(rec(s).root, `nav-${id}`).calls.includes("bg"));
  assert.deepEqual(active(setup(tabIn("drover-wakeups"))), ["wakeups"]);
  assert.deepEqual(active(setup(tabIn("drover-jira"))), ["sources"]);
  assert.deepEqual(active(setup(tabIn("drover-runs"))), ["runs"], "no cross-activation");
  assert.deepEqual(active(setup(tabIn("drover-agents"))), ["squads"], "no cross-activation");
  assert.deepEqual(active(setup(tabIn("drover-board"))), ["work"]);
  assert.deepEqual(active(setup(tabIn("drover-projects"))), ["projects"]);
  assert.deepEqual(active(setup(tabIn("terminal"))), []);
  assert.deepEqual(active(setup({ spaces: [], panes: [] })), [], "no tabs");
});

test("a disabled mod gives a dimmed item that does nothing on click", () => {
  const s = setup({ shared: off("drover-projects", "drover-github") });
  const r = rec(s);
  for (const id of ["nav-projects", "nav-sources"]) {
    const n = find(r.root, id);
    assert.equal(n.args.text_color[0], "dim", `${id} is dimmed`);
    assert.ok(!n.calls.includes("cursor_pointer"), `${id} is not clickable`);
    assert.equal(n.args.on_click, undefined, `${id} has no click handler`);
  }
  assert.deepEqual(s.runs, []);
  assert.deepEqual(s.overlays, []);
  const live = find(r.root, "nav-wakeups");
  assert.notEqual(live.args.text_color[0], "dim");
  assert.ok(live.calls.includes("cursor_pointer"));
});

test("while a mod's settings load its item is disabled, not clickable and starts nothing", () => {
  const s = setup({ ready: false });
  const n = find(rec(s).root, "nav-projects");
  assert.ok(!n.calls.includes("cursor_pointer"));
  assert.equal(n.args.on_click, undefined);
  assert.deepEqual(s.runs, []);
});

for (const n of [3, 30, 300]) {
  test(`render, ${n} cards: cold and warm render have no side effects and read no host lists`, () => {
    const s = setup({ tasks: cards(n) });
    const zero = Object.fromEntries(SIDE.map((k) => [k, 0]));
    const seen = () => Object.fromEntries(SIDE.map((k) => [k, s.calls[k]]));
    const b = seen(); rec(s);
    const cold = Object.fromEntries(SIDE.map((k) => [k, seen()[k] - b[k]]));
    assert.deepEqual(cold, zero, "cold render");
    const c = seen(); rec(s);
    assert.deepEqual(Object.fromEntries(SIDE.map((k) => [k, seen()[k] - c[k]])), zero, "warm render");
  });
}

test("init starts only the clock timer (30 s) and the page look (500 ms, memory only): no Needs cache, no 1 s refresh; render starts none", () => {
  const s = setup();
  assert.deepEqual(s.timers.map((x) => x.ms), [30000, 500]);
  const before = s.calls.every;
  rec(s); rec(s);
  assert.equal(s.calls.every, before);
});

test("a clock tick only repaints: no command, no overlay, no agent, no write, whatever the cards are", async () => {
  const s = setup({ tasks: cards(3) });
  s.raw["drover.tasks"] = cards(9);
  const before = { ...s.calls };
  s.tick(); s.tick();
  assert.deepEqual(s.runs, []);
  assert.deepEqual(s.overlays, []);
  for (const k of ["hc", "write", "set"]) assert.equal(s.calls[k], before[k], k); // the cache tick reads host agents() by design; it never writes or messages
  assert.ok(s.calls.notified > before.notified, "the clock timer repaints");
  assert.ok(!rec(s).ids.includes("nav-badge"), "there is no badge to follow the cards");
});

test("the clock shows HH:MM", () => {
  assert.match(find(rec(setup()).root, "nav-clock").args.child[0], /^\d{2}:\d{2}$/);
});

test("render reads memory only, by source", () => {
  const src = readFileSync(new URL("../drover-nav/main.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("  render("));
  for (const word of ["attention(", "needsCounts(", "loadMerged(", "watchRemote(", "remoteWriteState(", "loadRuns(", "terminals()", "agents()", "exec(", "hc("]) assert.ok(!body.includes(word), `render must not call ${word}`);
  assert.ok(!/\bsetBadge\b/.test(body), "render never writes the Dock badge");
});

test("the first item sits below the traffic lights; the layout's drag area still works around a click", () => {
  const r = rec(setup());
  assert.ok(find(r.root, "nav-root").args.pt[0] >= 44, "the lights (y 16, 12 px high) stay clear");
  assert.ok(find(r.root, "nav-work").args.on_mouse_down, "a press on an item is not a window drag");
  assert.equal(find(r.root, "nav-root").args.w[0], 76, "the NavRail artboard width");
});

// ---- fix round 1: keyboard ----
const key = (s, id, k) => { const n = find(rec(s).root, id); return n.args.on_key_down[0]({ key: k, keystroke: k, modifiers: {} }, s.cx); };

test("enabled items are keyboard tab stops, in order, and Enter or Space runs the same path as a click", () => {
  const s = setup();
  const r = rec(s);
  const stops = ITEMS.filter((i) => i.kind !== "page").map((i) => find(r.root, `nav-${i.id}`).args.tab_index?.[0]);
  assert.ok(stops.every(Number.isInteger), `every enabled item has a tab_index: ${stops}`);
  assert.deepEqual([...stops].sort((a, b) => a - b), stops, "in visual order");
  assert.equal(new Set(stops).size, stops.length, "unique");
  for (const id of ["nav-projects", "nav-work", "nav-runs"]) {
    for (const k of ["enter", "space"]) {
      const viaKey = setup(); key(viaKey, id, k);
      const viaClick = setup(); click(viaClick, id);
      assert.ok(viaKey.runs.length > 0, `${id} ${k} runs commands`);
      assert.deepEqual(viaKey.runs, viaClick.runs, `${id} ${k} = click`);
    }
  }
  const settings = setup(); key(settings, "nav-settings", "enter");
  assert.deepEqual(settings.overlays, [{ mod: "drover-config", kind: "dialog", width: 860, height: 620 }]);
});

test("other keys do nothing", () => {
  const s = setup();
  for (const k of ["a", "tab", "escape", "down"]) key(s, "nav-projects", k);
  assert.deepEqual(s.runs, []);
  assert.deepEqual(s.overlays, []);
});

test("a disabled item is not focusable and has no key handler", () => {
  const s = setup({ shared: off("drover-projects") });
  const n = find(rec(s).root, "nav-projects");
  assert.equal(n.args.tab_index, undefined, "no tab_index");
  assert.equal(n.args.on_key_down, undefined, "no key handler");
  assert.deepEqual(s.runs, []);
});

test("a key press on an item does not bubble to the window drag area", () => {
  const s = setup();
  let stopped = 0;
  const cx = { ...s.cx, stop_propagation() { stopped++; } };
  find(rec(s).root, "nav-projects").args.on_key_down[0]({ key: "enter", keystroke: "enter", modifiers: {} }, cx);
  assert.equal(stopped, 1);
});

// ---- FP2: Lucide icons (22 px, stroke 1.75) from mods/drover-nav/icons, drawn through svg(path)
const ICONS = new URL("../drover-nav/icons/", import.meta.url);
const iconFile = (id) => readFileSync(new URL(`${id}.svg`, ICONS), "utf8");

test("every item has a Lucide outline icon file: 24 box, stroke-width 1.75, round caps, drawn with currentColor", () => {
  for (const id of ITEMS.map((i) => i.id)) {
    assert.ok(existsSync(new URL(`${id}.svg`, ICONS)), `icons/${id}.svg`);
    const s = iconFile(id);
    assert.match(s, /viewBox="0 0 24 24"/, id);
    assert.match(s, /fill="none"/, id);
    assert.match(s, /stroke="currentColor"/, id);
    assert.match(s, /stroke-width="1\.75"/, id);
    assert.match(s, /stroke-linecap="round"/, id);
    assert.ok(/<path d="[^"]+"/.test(s), `${id} has a path`);
  }
});

test("the icons match the artboard paths (a sample per shape: terminal box, pulse, bell circle, doc)", () => {
  assert.match(iconFile("runs"), /d="M22 12h-4l-3 9L9 3l-3 9H2"/);
  assert.match(iconFile("agents"), /d="m7 9 3 3-3 3"/);
  assert.match(iconFile("artifacts"), /d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/);
  assert.match(iconFile("wakeups"), /d="M12 9v4l2 2"/);
  assert.match(iconFile("settings"), /d="M10 5H3"/); // sliders-horizontal; the id stays "settings"
});

test("each rendered entry draws its own icon file; no text glyph stands in for it", () => {
  const r = rec(setup());
  const shown = ITEMS.filter((i) => i.kind !== "page");
  assert.deepEqual(r.svgs, shown.map((i) => `mods/drover-nav/icons/${i.id}.svg`), "one svg per item, in render order (top zone, then bottom)");
  for (const g of ["▦", "▶", "⇄", "▣", "◷", "🏭", "⚙", "◉", "☰"]) assert.ok(!r.texts.includes(g), `no glyph ${g}`);
  for (const i of shown) assert.ok(existsSync(new URL(`../../${r.svgs[shown.indexOf(i)]}`, import.meta.url)), `${i.id}: the path resolves from the app root`);
});

test("the rail is 76 wide with 4 px between entries and no side padding; an entry is a 62 x 56 pill, radius 12, 22 px icon above an 11 px / weight 500 label", () => {
  const r = rec(setup());
  const root = find(r.root, "nav-root");
  assert.equal(root.args.gap[0], 4);
  assert.equal(root.args.px, undefined, "no side padding: the pills are centred");
  assert.equal(root.args.pb[0], 10);
  const n = find(r.root, "nav-work");
  assert.equal(n.args.w[0], 62);
  assert.equal(n.args.h[0], 56);
  assert.equal(n.args.rounded[0], 12);
  assert.equal(n.args.gap[0], 3);
  assert.ok(n.kids.some((k) => k.args.line_height?.[0] === "14px" && k.args.text_size?.[0] === 11), "the label is 11 px on a 14 px line");
});

test("the icons ship with Lucide's licence (ISC, and the Feather MIT notice it carries)", () => {
  const l = readFileSync(new URL("LICENSE", ICONS), "utf8");
  assert.match(l, /ISC License/);
  assert.match(l, /Lucide Icons and Contributors/);
  assert.match(l, /Cole Bemis/);
});

// ---- T-MXWC4G0Q985 round 3: the upgrade heal is hosted in the nav rail's shell look. The rail is the one drover block OUTSIDE the
// pages stack, so the heal fires even when Full pages (the default) shows another page — where the tab bars inside page-agents never start.
const healTree = (page, { needs = null, room = true, tasks = true } = {}) => ({ id: "root", type: "row", children: [
  { id: "nav", type: "block" }, { id: "sidebar", type: "column" },
  { id: "pages", type: "stack", active: page, children: [
    { id: "page-agents", type: "column", children: [{ id: "tabs-header", type: "stack", active: "tabs" }] }, { id: "page-work", type: "block" }] },
  { id: "drover", type: "column", hidden: false, children: [
    { id: "drover-room", type: "block", hidden: room }, { id: "drover-tasks", type: "block", hidden: tasks },
    ...(needs === null ? [] : [{ id: "drover-needs", type: "block", hidden: needs }])] },
]});
const healShows = (runs) => runs.filter(([c, a]) => c === "layout.show" && /^drover-(room|tasks)$/.test(a?.id ?? ""));

test("the nav look heals the persisted Needs-page clicks even with pages.active on a full page (the restart-into-full-pages upgrade state)", () => {
  const s = setup({ shared: { "drover.config": { "drover-nav": { full_pages: true } } } });
  s.host.layout = healTree("page-work");
  s.tick();
  assert.deepEqual([...new Set(healShows(s.runs).map(([, a]) => a.id))].sort(), ["drover-room", "drover-tasks"]);
  assert.ok(!s.runs.some(([c, a]) => c === "layout.show" && a.id === "drover"), "never the column: the owner's cmd-alt-b hide is respected");
});

test("the nav look heals before its own settings gates: an undecided nav still repairs the dock", () => {
  const s = setup({ ready: false });
  s.host.layout = healTree("page-work");
  s.tick();
  assert.deepEqual([...new Set(healShows(s.runs).map(([, a]) => a.id))].sort(), ["drover-room", "drover-tasks"]);
});

test("the nav look never heals one visible child, a compatibility layout with a Needs block, or the default state", () => {
  for (const layout of [healTree("page-work", { room: true, tasks: false }), healTree("page-work", { room: false, tasks: true }),
                        healTree("page-work", { needs: false }), healTree("page-work", { needs: true }), healTree("page-agents", { room: false, tasks: false })]) {
    const s = setup({ shared: { "drover.config": { "drover-nav": { full_pages: true } } } });
    s.host.layout = layout;
    s.tick();
    assert.deepEqual(healShows(s.runs), [], JSON.stringify(layout.children.at(-1).children.map((c) => [c.id, c.hidden])));
  }
});
