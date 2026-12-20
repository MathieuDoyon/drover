import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const C = await import("../_lib/config.js");
const CapsuleTabs = (await import("../drover-tabs/main.js")).default;
const Nav = (await import("../drover-nav/main.js")).default;
const mods = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, mods), "utf8");
const layout = () => JSON.parse(read("_layouts/drover.json"));
const loadView = async (mod) => {
  const entry = new URL(`${mod}/main.js`, mods);
  assert.ok(existsSync(entry), `${mod} must ship a Herdr view`);
  return (await import(entry.href)).default;
};
const loadTabs = () => loadView("drover-t3-tabs");
const loadMenu = () => loadView("drover-t3-menu");
const walk = (n) => n ? [n, ...(n.kids ?? n.children ?? []).flatMap(walk)] : [];
const byLabel = (tree, label) => walk(tree).find((n) => n.args.accessibility_label?.[0] === label);
const card = { id: "T-AGENT", title: "Agent card", column: "doing", agent: "t1" };

function boot({ enabled = true, linked = false } = {}) {
  C.resetCache();
  for (const mod of ["drover-nav", "drover-tabs", "drover-tasks"]) C.setSettings(mod, {});
  const host = globalThis.__host = {
    props: {}, home: "/home/test", appHome: "/no-app", layout: layout(),
    settings: { zoom: 1.5 }, theme: new Proxy({ foreground: "#fff", muted: "#888", hover: "#444", raised: "#333" }, { get: (t, k) => t[k] ?? "#222" }),
    state: {
      "drover.config": enabled ? { "drover-nav": { t3_tabs: true } } : {},
      "drover.tasks": linked ? [card] : [],
      "drover.runs": linked ? [{ id: "R-AGENT", task: card.id, space: "s2", terminals: [{ address: "t1", role: "leader" }] }] : [],
      "drover.projects": [],
    },
    focused: { space: "s1", tab: "a", pane: "p1", terminal: "t1", cwd: "/project" },
    spaces: [
      { id: "s1", name: "Alpha", folder: "/project", active: true, tabs: [{ id: "a", name: "Agent tab", named: true, active: true, index: 1 }, { id: "b", name: "Shell", named: true, active: false, index: 2 }] },
      { id: "s2", name: "Run room", tabs: [{ id: "c", name: "Run", active: true, index: 1 }] },
    ],
    agents: [{ address: "t1", title: "Agent One", pane_name: "Agent One", tab: "a", tab_name: "Agent tab", pane: "p1", focused: true, status: "idle", program: { name: "Claude Code", agent: true } }],
    panes: [{ pane: "p1", name: "Agent One", tab: "a", terminal: "t1", focused: true, cwd: "/project" }, { pane: "p2", tab: "b", terminal: "t2" }],
    terminals: [{ address: "t1", state: "live", name: "Agent One", turn: 2 }, { address: "t2", state: "live", name: "Shell" }],
    overlays: [], closed: [], ran: [], badge: [], notified: [], writes: [],
    openOverlay: (spec) => { host.overlays.push(spec); return `ov-${host.overlays.length}`; },
    closeOverlay: (id) => host.closed.push(id),
    run: (name, args) => {
      host.ran.push([name, args]);
      if (name === "layout.select") walk(host.layout).find((n) => n.id === args.stack).active = args.child;
    },
    setBadge: (text) => host.badge.push(text),
    writeTextFile: (...args) => host.writes.push(args),
    exec: async () => ({ code: 1, stdout: "", stderr: "" }),
  };
  const timers = [], timer = () => ({ cancel() {} });
  const cx = { notify() {}, stop_propagation() {}, spawn() {}, focus_handle: () => ({ focus() {}, is_focused: () => false }),
    timer: { every: (_ms, f) => { timers.push(f); return timer(); }, after: timer } };
  const mount = (View, props = {}) => {
    host.props = props;
    const view = new View();
    view.init(props, cx);
    return view;
  };
  const render = (view, props = {}) => {
    host.props = props;
    globalThis.__rec = { ids: [], texts: [], svgs: [] };
    try {
      return { tree: view.render(cx)?.[NODE], ...globalThis.__rec };
    } finally { globalThis.__rec = undefined; }
  };
  return { host, cx, mount, render, tick: () => timers.forEach((fn) => fn(cx)) };
}

function click(tree, label, cx) {
  const handler = byLabel(tree, label)?.args.on_click?.[0];
  assert.equal(typeof handler, "function", `${label} is clickable`);
  handler({}, cx);
}

function press(tree, label, button, event, cx) {
  const handler = byLabel(tree, label)?.args[`on_mouse_down:${button}`]?.[1];
  assert.equal(typeof handler, "function", `${label} handles a ${button} press`);
  handler(event, cx);
}

test("the Agents page ships the copied header and keeps the capsule bar available", () => {
  const page = walk(layout()).find((n) => n.id === "page-agents");
  const placed = walk(page).map((n) => n.content?.mod);
  assert.ok(placed.includes("drover-tabs"), "keep the capsule bar");
  assert.ok(placed.includes("drover-t3-tabs"), "mount the namespaced T3 header");
});

for (const mod of ["drover-t3-tabs", "drover-t3-menu"]) {
  test(`${mod} ships its Apache license, upstream attribution and modified entry point`, () => {
    assert.ok(existsSync(new URL(`${mod}/LICENSE-APACHE`, mods)), "the mod carries its own Apache license");
    assert.match(read(`${mod}/LICENSE-APACHE`), /Apache License\s+Version 2\.0/);
    const notice = read(`${mod}/NOTICE`);
    assert.match(notice, /JinJieBeWater\/herdr-t3/);
    assert.match(notice, /c329f3aea8d8c501a9ac93b65fc1d84763ff0f43/);
    assert.match(read(`${mod}/main.js`).split("\n").slice(0, 8).join("\n"), /(?:\/\/|\/\*)[^\n]*modified/i);
  });
}

test("the T3 header follows the live opt-in in both directions without disturbing the Dock badge", async () => {
  const Tabs = await loadTabs();
  const { host, mount, render, tick } = boot({ enabled: false });
  host.state["drover.tasks"] = [{ ...card, agent: "t90" }];
  const capsules = mount(CapsuleTabs);
  const tabs = mount(Tabs);
  mount(Nav);
  const selected = () => {
    const stack = walk(host.layout).find((n) => n.id === "tabs-header");
    return stack.children.find((n) => n.id === stack.active).content.mod;
  };
  assert.equal(selected(), "drover-tabs", "the layout's default is the capsule bar");
  assert.ok(render(capsules).ids.includes("tab-a"), "capsules remain the default");
  assert.equal(byLabel(render(tabs).tree, "Alpha"), undefined, "the T3 breadcrumb is off by default");
  assert.deepEqual(host.badge, ["1"]);

  host.state["drover.config"] = { "drover-nav": { t3_tabs: true } };
  tick();
  assert.equal(selected(), "drover-t3-tabs", "the layout swaps the visible header");
  const on = render(tabs);
  assert.ok(byLabel(on.tree, "Alpha") && byLabel(on.tree, "Agent One"), "project and agent appear without remounting");
  assert.ok(byLabel(on.tree, "Shell"), "the terminal tab is in the T3 header");
  host.state["drover.config"] = { "drover-nav": { t3_tabs: false } };
  tick();
  assert.equal(selected(), "drover-tabs", "the layout switches back to capsules");
  assert.equal(byLabel(render(tabs).tree, "Alpha"), undefined);
  assert.ok(render(capsules).ids.includes("tab-a"));
  assert.deepEqual(host.badge, ["1"], "switching views never clears or rewrites the badge");
});

for (const [label, kind, target] of [
  ["Alpha", "space-switch", { id: "s1" }],
  ["Agent One", "agent", { address: "t1" }],
]) {
  test(`the ${kind} breadcrumb popup hangs below its control, stays lit, and a second press dismisses it`, async (t) => {
    const Tabs = await loadTabs(), Menu = await loadMenu();
    const { host, cx, mount, render } = boot();
    let now = 1000;
    t.mock.method(Date, "now", () => now);
    const originalKey = kind === "agent" ? "t3-menu.closed" : "t3-menu.spaceClosed";
    host.state[originalKey] = 2000;
    const tabs = mount(Tabs), bounds = { x: 120, y: 30, width: 140, height: 36 };
    const paint = (tree) => walk(byLabel(tree, label)).map((n) =>
      [n.args.bg?.[0], n.args.text_color?.[0], n.args.opacity?.[0]]);
    const idle = render(tabs).tree;
    const unlit = paint(idle);
    press(idle, label, "left", { bounds }, cx);
    click(idle, label, cx);
    assert.equal(host.overlays.length, 1, "an upstream close stamp does not swallow a Drover click");
    const spec = host.overlays[0];
    assert.equal(spec.mod, "drover-t3-menu");
    assert.equal(spec.kind, "popup");
    assert.equal(spec.props.tab, kind);
    assert.deepEqual(spec.props.target, target);
    assert.deepEqual(spec.at, { x: 120, y: 72 }, "left edge aligned; 4 logical pixels below the control at 1.5×");
    const lit = render(tabs).tree;
    assert.notDeepEqual(paint(lit), unlit, "the opener stays visibly lit with no hover event");

    const popupProps = { ...spec.props, overlay: "ov-1" };
    const menu = mount(Menu, popupProps);
    if (kind === "space-switch") assert.ok(byLabel(render(menu, popupProps).tree, "New tab"));
    host.props = {};
    now += 100;
    press(lit, label, "left", { bounds }, cx);
    host.props = popupProps;
    await menu.close(cx); // Herdr closes the outside popup between the mouse press and the click.
    host.props = {};
    click(lit, label, cx);
    assert.equal(host.overlays.length, 1, "the dismissing click does not open a second popup");
    assert.deepEqual(paint(render(tabs).tree), unlit);
    assert.equal(host.state[originalKey], 2000, "the original T3 popup stamp is untouched");
  });
}

test("right-clicking a slim tab opens Drover's tab menu, whose Close routes to Drover's tab handler", async () => {
  const Tabs = await loadTabs(), Menu = await loadMenu();
  const { host, cx, mount, render } = boot();
  const tabs = mount(Tabs);
  press(render(tabs).tree, "Shell", "right", {}, cx);
  const spec = host.overlays[0];
  assert.equal(spec?.mod, "drover-t3-menu");
  assert.equal(spec.props.tab, "tab");
  assert.deepEqual(spec.props.target, { id: "b", space: "s1" });
  assert.deepEqual(host.ran, [], "right-clicking does not select the tab");
  const props = { ...spec.props, overlay: "ov-1" };
  const menu = mount(Menu, props);
  click(render(menu, props).tree, "Close", cx);
  assert.ok(host.ran.some(([cmd]) => cmd === "drover-t3-tabs.close-tab:b"), "the namespaced close handler owns seen protection");
  assert.deepEqual(host.closed, ["ov-1"]);
});

test("the agent menu opens the matching Drover room and card, and omits both when neither exists", async () => {
  const Menu = await loadMenu();
  const props = { tab: "agent", target: { address: "t1" }, overlay: "agent-menu" };
  const { host, cx, mount, render } = boot({ linked: true });
  let view = mount(Menu, props);
  const labels = render(view, props).tree;
  assert.ok(byLabel(labels, "Copy address"), "standard agent actions are still present");
  click(labels, "Open room", cx);
  assert.ok(host.ran.some(([cmd, args]) => cmd === "space.select" && args?.id === "s2"), "go to the associated run's space");

  view = mount(Menu, props);
  click(render(view, props).tree, `Open card ${card.id}`, cx);
  assert.ok(host.overlays.some((o) => o.mod === "drover-todos" && o.props?.edit === card.id), "open the agent's card editor");

  host.state["drover.runs"] = [];
  host.state["drover.tasks"] = [];
  const unlinked = render(mount(Menu, props), props).tree;
  assert.ok(byLabel(unlinked, "Copy address"), "an unlinked agent still has a standard menu");
  assert.equal(byLabel(unlinked, "Open room"), undefined);
  assert.equal(byLabel(unlinked, `Open card ${card.id}`), undefined);
});

test("the pane menu zooms the target via Herdr without writing a layout file", async () => {
  const Menu = await loadMenu();
  const props = { tab: "pane", target: { pane: "p1", terminal: "t1" }, overlay: "pane-menu" };
  const { host, cx, mount, render } = boot();
  const view = mount(Menu, props);
  click(render(view, props).tree, "Zoom pane", cx);
  assert.deepEqual(host.ran, [["pane.zoom", { pane: "p1" }]]);
  assert.deepEqual(host.writes, []);
});
