// Wave 2 Agent sidebar (T-MXTFCP5TN5O): adapted herdr-t3 t3-inbox as mods/drover-t3-inbox behind Settings > Interface > Agent sidebar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const C = await import("../_lib/config.js");
const IO = await import("../_lib/io.js");
const Nav = (await import("../drover-nav/main.js")).default;
const Menu = (await import("../drover-t3-menu/main.js")).default;
const mods = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, mods), "utf8");
const walk = (n) => (n ? [n, ...(n.kids ?? n.children ?? []).flatMap(walk)] : []);
const find = (n, id) => walk(n).find((x) => x.id === id) ?? null;
const byLabel = (n, label) => walk(n).find((x) => x.args.accessibility_label?.[0] === label) ?? null;

const loadInbox = async () => {
  const entry = new URL("drover-t3-inbox/main.js", mods);
  assert.ok(existsSync(entry), "mods/drover-t3-inbox/main.js must exist");
  return (await import(entry.href)).default;
};

const FULL = (o = {}) => ({
  id: "root", type: "row", children: [
    { id: "sidebar", children: [{ id: "sidebar-lists", children: [
      { id: "spaces", hidden: false, ...(o.spaces ?? {}) },
      { id: "agents", hidden: false, ...(o.agents ?? {}) },
      { id: "agent-sidebar", hidden: true, ...(o.side ?? {}) },
    ] }] },
    { id: "pages", type: "stack", active: "page-agents", children: [{ id: "page-agents" }, { id: "page-projects" }] },
    { id: "tabs-header", type: "stack", active: "tabs", children: [{ id: "tabs" }, { id: "t3-tabs" }] },
    { id: "drover", hidden: false, ...(o.drover ?? {}) },
  ],
});

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

function boot({ cfg = {}, props = { menu: "drover-t3-menu", newMenu: "new-menu" }, agents = [], terminals = [], panes = [], spaces, layout = FULL(), tasks = [], runs = [], state = {} } = {}) {
  globalThis.localStorage = makeStorage();
  C.resetCache();
  for (const m of ["drover-tasks", "drover-tabs", "drover-nav", "drover-projects"]) C.setSettings(m, {});
  IO.resetRemoteWriter();
  const host = globalThis.__host = {
    props, notified: [], home: "/h", appHome: "/nowhere",
    state: {
      "drover.tasks": tasks, "drover.projects": [], "drover.runs": runs,
      "drover.config": { "drover-nav": cfg }, ...state,
    },
    focused: { space: "s1", tab: "tab-t1", pane: "p-t1", terminal: "t1", cwd: "/work" },
    spaces: spaces ?? [
      { id: "s1", name: "drover-herdr", folder: "/work", active: true, tabs: [{ id: "tab-t1", index: 1, name: "a", active: true }, { id: "tab-t2", index: 2, name: "b" }] },
      { id: "s2", name: "Pairstone", folder: "/pair", tabs: [{ id: "tab-t3", index: 1, name: "c" }] },
    ],
    panes: panes.length ? panes : [
      { pane: "p-t1", tab: "tab-t1", terminal: "t1", branch: "feat/sidebar", cwd: "/work" },
      { pane: "p-t2", tab: "tab-t2", terminal: "t2", branch: "main", cwd: "/work" },
      { pane: "p-t3", tab: "tab-t3", terminal: "t3", branch: "fix/bug", cwd: "/pair" },
    ],
    agents, terminals, layout, window: { active: true }, commands: [], settings: { zoom: 1 },
    ran: [], hcs: [], overlays: [], closed: [], order: [], writes: [],
    exec: async () => ({ code: 1, stdout: "", stderr: "" }),
    hc: async (a) => { host.hcs.push(a); return { code: 0, stdout: "", stderr: "" }; },
    readTextFile: async () => null,
    writeTextFile: (...args) => { host.writes.push(args); },
    watchFolder: async () => {},
    run: (n, a) => host.ran.push([n, a]),
    openOverlay: (o) => { host.overlays.push(o); return `ov-${host.overlays.length}`; },
    closeOverlay: (id) => { host.closed.push(id); },
    setBadge: () => {},
    setAgentOrder: (o) => host.order.push(o),
  };
  const timers = [], timer = () => ({ cancel() {} });
  const cx = {
    notify() {}, stop_propagation() {}, bind_keys() {},
    spawn(f) { return Promise.resolve().then(() => f(cx)); },
    focus_handle: () => ({ focus() {}, is_focused: () => false }),
    timer: { every: (_ms, f) => { timers.push(f); return timer(); }, after: () => timer() },
  };
  const mount = (View, p = props) => { host.props = p; const v = new View(); v.init(p, cx); return v; };
  const render = (v, p = props) => {
    host.props = p;
    globalThis.__rec = { ids: [], texts: [], svgs: [] };
    try { return { root: v.render(cx)?.[NODE], ...globalThis.__rec }; } finally { globalThis.__rec = undefined; }
  };
  const tick = () => { for (const f of timers) f(cx); };
  return { host, cx, mount, render, tick };
}

const ag = (address, status, o = {}) => ({
  address, tab: `tab-${address}`, tab_name: address, title: `Agent ${address} gjpqy`,
  status, pane: `p-${address}`, space: "s1", space_name: "drover-herdr",
  focused: address === "t1", seq: 1, program: { agent: true, name: "Claude Code" }, ...o,
});
const term = (address, o = {}) => ({ address, state: "live", parent: null, turn: 3, status: "idle", labels: {}, ...o });

test("drover-t3-inbox ships Apache-2.0 license, NOTICE, icons/LICENSE, modified headers, clean files, and safe namespaces", () => {
  const dir = new URL("drover-t3-inbox/", mods);
  assert.ok(existsSync(dir), "mods/drover-t3-inbox directory must exist");
  assert.ok(existsSync(new URL("LICENSE-APACHE", dir)), "LICENSE-APACHE");
  assert.match(read("drover-t3-inbox/LICENSE-APACHE"), /Apache License\s+Version 2\.0/);
  const notice = read("drover-t3-inbox/NOTICE");
  assert.match(notice, /JinJieBeWater\/herdr-t3/);
  assert.match(notice, /c329f3aea8d8c501a9ac93b65fc1d84763ff0f43/);
  assert.ok(existsSync(new URL("icons/LICENSE", dir)), "icons/LICENSE");
  assert.match(read("drover-t3-inbox/main.js").split("\n").slice(0, 8).join("\n"), /(?:\/\/|\/\*)[^\n]*modified/i);
  const files = readdirSync(dir);
  for (const forbidden of ["check-inbox.cjs", "check-kit.js"]) {
    assert.ok(!files.includes(forbidden), `must not ship ${forbidden}`);
  }
  const tracked = execFileSync("git", ["ls-files", "mods/drover-t3-inbox"], { encoding: "utf8" }).split("\n").filter(Boolean);
  for (const generated of ["gpui-kit.d.ts", "jsconfig.json"]) {
    assert.ok(!tracked.includes(`mods/drover-t3-inbox/${generated}`), `must not track generated ${generated} in git`);
  }
  assert.equal(files.filter((f) => f.endsWith(".cjs")).length, 0, "no .cjs scripts");
  assert.ok(files.includes("t3-state.js"), "local T3 state lives in t3-state.js");
  assert.equal(read("drover-t3-inbox/store.js"), read("_lib/store.js"), "store.js is the synced _lib/store.js copy");
  assert.match(read("drover-t3-inbox/t3-state.js"), /drover-t3\.pins/);

  // No un-namespaced t3-inbox/t3-menu/t3-tabs/mods/t3-inbox leaks in runtime code strings
  const ownJs = ["main.js", "actions.js", "filter.js", "snooze.js", "row-view.js", "list-view.js", "menu.js", "notice.js", "project.js", "drag.js", "focus.js", "t3-state.js", "space-arrival.js"];
  for (const f of ownJs) {
    assert.ok(files.includes(f), `missing ${f}`);
    const code = read(`drover-t3-inbox/${f}`).replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(code, /["'`]mods\/t3-inbox\b/, `${f}: un-namespaced mods/t3-inbox asset path`);
    assert.doesNotMatch(code, /["'`](?:t3-inbox|t3-menu|t3-tabs|t3-chrome)\b/, `${f}: un-namespaced t3-* mod/command ref`);
    assert.doesNotMatch(code, /(?:\(\s*globalThis\s*\)|\bglobalThis)\s*(?:\.\s*t3[A-Z]|\[\s*["'`]t3[A-Z])/, `${f}: un-namespaced globalThis.t3* registry`);
    assert.doesNotMatch(code, /writeTextFile/, `${f}: must never rewrite layout JSON`);
  }
});

test("drover-t3-inbox never reads or writes upstream-colliding bare localStorage keys", () => {
  const dir = new URL("drover-t3-inbox/", mods);
  const storageKeys = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    const code = read(`drover-t3-inbox/${f}`);
    for (const m of code.matchAll(/\blocalStorage\.(?:getItem|setItem|removeItem)\(\s*["'`]([^"'`]+)/g)) storageKeys.push([f, m[1]]);
    for (const m of code.matchAll(/\breadLocal\(\s*["'`]([^"'`]+)/g)) storageKeys.push([f, m[1]]);
  }
  assert.deepEqual(storageKeys.filter(([, key]) => !key.startsWith("drover-t3-inbox.")), [], "every localStorage key must be namespaced away from upstream t3-inbox");
});

test("superseded hand-built agent-sidebar code is removed from mods/drover-tabs/main.js", () => {
  const src = read("drover-tabs/main.js");
  assert.doesNotMatch(src, /part\s*===\s*["']agent-sidebar["']/, "hand-built agent-sidebar part must be removed");
  assert.doesNotMatch(src, /\binitSidebar\b|\bsettleSidebar\b/, "superseded sidebar methods must be removed from drover-tabs");
});

test("_lib/agentside.js carries only the live sidebarSettle seam, not the superseded hand-built inbox model", () => {
  const src = read("_lib/agentside.js");
  for (const name of ["agentRows", "needsRows", "menuItems", "projectOfAgent", "STATE_WORD", "INBOX_MODES", "nextInboxMode"]) {
    assert.doesNotMatch(src, new RegExp(`export\\s+(?:function|const)\\s+${name}\\b`), `${name} is dead duplicate hand-built sidebar logic`);
  }
  assert.match(src, /export\s+function\s+sidebarSettle\b/);
  assert.match(src, /export\s+const\s+HID_KEY\b/);
});

test("live drover-nav.agent_sidebar toggle: default OFF leaves native blocks untouched; ON swaps to agent-sidebar; OFF restores only what it hid", () => {
  const { host, mount, tick } = boot({ cfg: {} });
  mount(Nav);
  tick();
  assert.deepEqual(host.ran.filter(([n]) => n.startsWith("layout.")), [], "OFF by default: no layout ops");

  // Even when owner hid agents beforehand, turning ON hides only spaces, and turning OFF restores only spaces
  host.layout = FULL({ spaces: { hidden: false }, agents: { hidden: true }, side: { hidden: true } });
  host.state["drover.config"] = { "drover-nav": { agent_sidebar: true, t3_tabs: true } };
  tick();
  assert.deepEqual(
    host.ran.filter(([n]) => n === "layout.hide" || n === "layout.show"),
    [["layout.hide", { id: "spaces" }], ["layout.show", { id: "agent-sidebar" }]],
  );
  assert.deepEqual(host.state["drover.agentside.hid"], ["spaces"]);

  host.ran.length = 0;
  host.layout = FULL({ spaces: { hidden: true }, agents: { hidden: true }, side: { hidden: false } });
  host.state["drover.config"] = { "drover-nav": { agent_sidebar: false, t3_tabs: true } };
  tick();
  assert.deepEqual(
    host.ran.filter(([n]) => n === "layout.hide" || n === "layout.show"),
    [["layout.show", { id: "spaces" }], ["layout.hide", { id: "agent-sidebar" }]],
  );
  assert.deepEqual(host.state["drover.agentside.hid"], []);
});

test("header actions: Search opens drover-jump, Add project opens Drover Projects, New agent opens new-menu", async () => {
  const Inbox = await loadInbox();
  const { host, cx, mount, render } = boot({ agents: [ag("t1", "idle")], terminals: [term("t1")] });
  const v = mount(Inbox);
  const r = render(v);

  find(r.root, "inbox-search").args.on_click[0]({}, cx);
  assert.ok(host.ran.some(([n, a]) => n === "mod.open" && a?.name === "drover-jump"), "Search -> drover-jump");

  host.ran.length = 0;
  find(r.root, "inbox-new-space").args.on_click[0]({}, cx);
  assert.ok(host.ran.some(([n, a]) => (n === "tab.new" && a?.mod === "drover-projects") || (n === "mod.open" && a?.name === "drover-projects") || (n === "layout.select" && a?.child === "page-projects")), "Add project -> Drover Projects");

  host.overlays.length = 0;
  find(r.root, "inbox-new-tab").args.on_click[0]({}, cx);
  assert.ok(host.overlays.some((o) => o.mod === "new-menu" && o.kind === "popup"), "New agent -> new-menu overlay");
});

test("floating popovers ONLY (openOverlay + hang): filter, snooze, row menu (.../right-click), and project tab popover never render inline", async () => {
  // Source contract: no inline Popover for scope or snooze menus
  assert.doesNotMatch(read("drover-t3-inbox/filter.js"), /Popover\.new/, "filter popover must use openOverlay + hang(), not inline Popover");
  assert.doesNotMatch(read("drover-t3-inbox/snooze.js"), /Popover\.new\(`snooze-menu-/, "snooze menu must use openOverlay + hang(), not inline Popover");

  const Inbox = await loadInbox();
  const { host, cx, mount, render } = boot({
    agents: [ag("t1", "idle"), ag("t2", "done", { space: "s2", space_name: "Pairstone" })],
    terminals: [term("t1"), term("t2")],
  });
  const v = mount(Inbox);
  v.hovered = "t1";
  const r = render(v);
  const bounds = { x: 100, y: 80, width: 28, height: 24 };

  // 1. Filter popover -> openOverlay + hang()
  const scopeBtn = find(r.root, "inbox-scope");
  assert.ok(scopeBtn, "inbox-scope button exists");
  scopeBtn.args["on_mouse_down:left"][1]({ bounds }, cx);
  scopeBtn.args.on_click[0]({}, cx);
  const scopeOv = host.overlays.at(-1);
  assert.equal(scopeOv?.mod, "drover-t3-inbox");
  assert.equal(scopeOv?.kind, "popup");
  assert.equal(scopeOv?.props?.scopePopup, true);
  assert.ok(scopeOv?.at && typeof scopeOv.at.x === "number" && typeof scopeOv.at.y === "number", "filter popover uses hang(bounds)");

  // 2. Snooze menu -> openOverlay + hang()
  const snoozeBtn = find(r.root, "snooze-t1");
  assert.ok(snoozeBtn, "snooze-t1 button exists");
  snoozeBtn.args["on_mouse_down:left"][1]({ bounds }, cx);
  snoozeBtn.args.on_click[0]({}, cx);
  const snoozeOv = host.overlays.at(-1);
  assert.equal(snoozeOv?.mod, "drover-t3-menu");
  assert.equal(snoozeOv?.kind, "popup");
  assert.equal(snoozeOv?.props?.tab, "snooze");
  assert.deepEqual(snoozeOv?.props?.target, { address: "t1" });
  assert.ok(snoozeOv?.at && typeof snoozeOv.at.x === "number", "snooze popover uses hang(bounds)");

  // 3. Row menu (... button AND right-click) -> openOverlay + hang()
  const moreBtn = find(r.root, "more-t1");
  assert.ok(moreBtn, "row ... button exists");
  moreBtn.args["on_mouse_down:left"][1]({ bounds }, cx);
  moreBtn.args.on_click[0]({}, cx);
  const moreOv = host.overlays.at(-1);
  assert.equal(moreOv?.mod, "drover-t3-menu");
  assert.equal(moreOv?.kind, "popup");
  assert.equal(moreOv?.props?.tab, "agent");
  assert.deepEqual(moreOv?.props?.target, { address: "t1" });
  assert.ok(moreOv?.at && typeof moreOv.at.x === "number", "row ... menu uses hang(bounds)");

  const cardEl = find(r.root, "card-t1");
  const prevCount = host.overlays.length;
  cardEl.args["on_mouse_down:right"][1]({ bounds }, cx);
  assert.equal(host.overlays.length, prevCount + 1, "right-click opens floating menu");
  assert.equal(host.overlays.at(-1).mod, "drover-t3-menu");
  assert.equal(host.overlays.at(-1).props.tab, "agent");

  // 4. Project tab popover -> openOverlay + hang()
  const projBtn = find(r.root, "project-t1");
  assert.ok(projBtn, "row project trigger exists");
  projBtn.args["on_mouse_down:left"][1]({ bounds }, cx);
  projBtn.args.on_click[0]({}, cx);
  const projOv = host.overlays.at(-1);
  assert.equal(projOv?.mod, "drover-t3-menu");
  assert.equal(projOv?.kind, "popup");
  assert.equal(projOv?.props?.tab, "space-switch");
  assert.deepEqual(projOv?.props?.target, { id: "s1" });
  assert.ok(projOv?.at && typeof projOv.at.x === "number", "project tab popover uses hang(bounds)");
});

test("row titles do not clip descenders (no tight h(20) on 14px truncated title)", async () => {
  const Inbox = await loadInbox();
  const { mount, render } = boot({ agents: [ag("t1", "idle")], terminals: [term("t1")] });
  const v = mount(Inbox);
  const r = render(v);
  const titleRow = find(r.root, "title-t1");
  assert.ok(titleRow, "card title wrapper exists");
  assert.ok(!titleRow.args.h || titleRow.args.h[0] >= 22, "title row height must be >= 22 (not 20) to avoid clipping descenders");
});

test("working Filter (scopePopup), Settle, Snooze, Pin, Mark unread, and drover-t3-menu Open room + Open card", async () => {
  const Inbox = await loadInbox();
  const card = { id: "T-CARD1", title: "My card", column: "doing", agent: "t1" };
  const { host, cx, mount, render } = boot({
    agents: [ag("t1", "idle"), ag("t2", "done", { space: "s2", space_name: "Pairstone" })],
    terminals: [term("t1", { turn: 4 }), term("t2", { turn: 2 })],
    tasks: [card],
    runs: [{ id: "R-1", task: card.id, space: "s2", terminals: [{ address: "t1", role: "leader" }] }],
    layout: FULL({ spaces: { hidden: true }, agents: { hidden: true }, side: { hidden: false } }),
  });

  // Scope popup filters by space
  const pop = mount(Inbox, { scopePopup: true, overlay: "ov-scope" });
  const pr = render(pop, { scopePopup: true, overlay: "ov-scope" });
  find(pr.root, "scope-s2").args.on_click[0]({ modifiers: { shift: false } }, cx);
  assert.deepEqual(host.state["drover-t3-inbox.scope"], ["s2"]);
  assert.ok(host.closed.includes("ov-scope"));

  const v = mount(Inbox);
  const filtered = render(v);
  assert.ok(find(filtered.root, "card-t2"), "filtered space s2 card shown");
  assert.equal(find(filtered.root, "card-t1"), null, "other space s1 card hidden by filter");

  // Clear filter -> Settle works
  host.state["drover-t3-inbox.scope"] = [];
  v.hovered = "t1";
  const r = render(v);
  find(r.root, "settle-t1").args.on_click[0]({}, cx);
  await Promise.resolve();
  assert.ok(host.hcs.some((a) => a[0] === "label" && a[1] === "t1" && /^settled=/.test(a[2])), "Settle writes settled label");

  // drover-t3-menu on agent in inbox mode follows the Agents artboard: row state actions first, then Open room / Open card <id>.
  const mProps = { tab: "agent", target: { address: "t1" }, overlay: "ov-menu" };
  const menu = mount(Menu, mProps);
  const mr = render(menu, mProps);
  const expectedMenu = ["Pin", "Settle", "Snooze", "Mark unread", "Open room", `Open card ${card.id}`];
  const labels = walk(mr.root).map((x) => x.args.accessibility_label?.[0]).filter(Boolean);
  const positions = expectedMenu.map((label) => labels.indexOf(label));
  for (const [i, label] of expectedMenu.entries()) assert.notEqual(positions[i], -1, `drover-t3-menu offers ${label}`);
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), "artboard menu order: state actions before Open room / Open card");
  byLabel(mr.root, "Pin").args.on_click[0]({}, cx);
  await Promise.resolve();
  assert.ok((host.state["drover-t3.pins"] ?? []).includes("t1"), "Pin updates drover-t3.pins");

  const menu2 = mount(Menu, mProps);
  const mr2 = render(menu2, mProps);
  byLabel(mr2.root, "Mark unread").args.on_click[0]({}, cx);
  await Promise.resolve();
  assert.ok(host.hcs.some((a) => a[0] === "label" && a[1] === "t1" && a[2] === "herdr.seen=3"), "Mark unread decrements herdr.seen");

  const menu3 = mount(Menu, mProps);
  const mr3 = render(menu3, mProps);
  byLabel(mr3.root, "Open room").args.on_click[0]({}, cx);
  assert.ok(host.ran.some(([n, a]) => n === "space.select" && a?.id === "s2"), "Open room selects run space");

  const menu4 = mount(Menu, mProps);
  const mr4 = render(menu4, mProps);
  byLabel(mr4.root, `Open card ${card.id}`).args.on_click[0]({}, cx);
  assert.ok(host.overlays.some((o) => o.mod === "drover-todos" && o.props?.edit === card.id), "Open card opens card editor");
});
