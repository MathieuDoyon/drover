// The Artifacts page view (drover-artifacts) against a fake host: one scan, folded rows, the reader's markdown call, read-only, Refresh, stale reads.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { until } from "./stubs/until.js";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const T = new Proxy({}, { get: (_t, k) => `#${String(k)}` });
const ROOT = "/home/u/.config/drover-herdr/work";
const BIN = "/app/mods/drover-agents/bin/drover-artifacts";
let execs, writes, host;
globalThis.__host = { props: {}, state: {}, notified: [], theme: T };
const { default: Artifacts } = await import("../drover-artifacts/main.js");

const NOW = Date.now();
const FILES = [
  { rel: "P-HERD/ui-v2/plan.md", size: 1900, mtime: NOW }, { rel: "P-HERD/ui-v2/design.md", size: 500, mtime: NOW - 6e4 },
  { rel: "P-HERD/lane-T-1.md", size: 10, mtime: NOW - 1e5 }, { rel: "_free/x.md", size: 7, mtime: NOW - 1e7 },
];
let scanFiles, texts;
const setup = (state = {}) => {
  execs = []; writes = []; texts = { "P-HERD/ui-v2/plan.md": { text: "# Plan\n\n<img src=x onerror=alert(1)>\n", truncated: false, size: 1900 } };
  scanFiles = FILES;
  host = globalThis.__host = {
    props: {}, state: { "drover.projects": [{ id: "P-HERD", name: "drover-herdr" }], ...state }, notified: [], theme: T, home: "/home/u", appHome: "/app", layout: null, run() {},
    writeTextFile: (...a) => writes.push(a),
    exec: async (cmd, args) => {
      execs.push([cmd, ...args]);
      if (cmd === BIN && args[0] === "scan") return { code: 0, stdout: JSON.stringify({ files: scanFiles, truncated: false }), stderr: "" };
      if (cmd === BIN && args[0] === "read") return { code: 0, stdout: JSON.stringify(texts[args[3]] ?? null), stderr: "" };
      if (cmd === "open") return { code: 0, stdout: "", stderr: "" };
      return { code: 1, stdout: "", stderr: "unexpected" };
    },
  };
};
const mount = async () => {
  const timers = [];
  const cx = { notify() {}, stop_propagation() {}, spawn: (fn) => fn(cx), timer: { every: (...a) => timers.push(a), after() {} }, write_to_clipboard: (t) => { cx.clip = t; }, focus_handle: () => ({ focus: () => { cx.focuses = (cx.focuses ?? 0) + 1; } }) };
  const view = new Artifacts(); view.init({}, cx);
  await until(() => execs.some((e) => e[1] === "scan"), "scan started");
  await until(() => view.index, "scan done");
  return { view, cx, timers };
};
const render = (view, cx) => {
  globalThis.__rec = { ids: [], texts: [], md: [], inputs: [], svgs: [] };
  const root = view.render(cx);
  const r = { ...globalThis.__rec, root }; globalThis.__rec = null; return r;
};
const find = (n, id) => {
  if (!n) return null;
  if (n.id === id) return n;
  for (const k of n.kids ?? []) { const hit = find(k, id); if (hit) return hit; }
  return null;
};
const popover = (r, name) => find(r.root[NODE], `pop-${name}`);
const openPopover = (view, cx, name) => {
  const pop = popover(render(view, cx), name);
  assert.ok(pop, `pop-${name} exists`);
  pop.args.on_open_change[0](true, cx);
  return render(view, cx);
};
beforeEach(() => setup());

test("opens with one scan through the helper on the work folder, and never re-scans on repaint", async () => {
  const { view, cx } = await mount();
  assert.deepEqual(execs.filter((e) => e[1] === "scan"), [[BIN, "scan", "--root", ROOT]]);
  for (let i = 0; i < 5; i++) render(view, cx);
  assert.equal(execs.filter((e) => e[1] === "scan").length, 1);
});

test("the page header, the project names and the folded tree come from the scan; nothing is read before a file is selected", async () => {
  const { view, cx } = await mount();
  const r = render(view, cx);
  assert.ok(r.texts.includes("Artifacts") && r.texts.includes("Refresh"));
  assert.ok(r.texts.includes("4 Markdown files · 1 project + 1 other"), r.texts.join("|"));
  assert.ok(r.texts.includes("drover-herdr") && r.texts.includes("No project"));
  assert.ok(r.ids.includes("tree") || r.ids.some((i) => i.startsWith("row-")));
  assert.equal(execs.filter((e) => e[1] === "read").length, 0);
  assert.equal(r.md.length, 0, "no reader markdown without a selection");
});

test("selecting a file reads it through the helper (bounded) and shows it with TextView.markdown, raw HTML OFF and selectable", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/plan.md", cx);
  await until(() => view.text != null, "read done");
  assert.deepEqual(execs.find((e) => e[1] === "read"), [BIN, "read", "--root", ROOT, "P-HERD/ui-v2/plan.md", "--max", "262144"]);
  const r = render(view, cx);
  assert.equal(r.md.length, 1);
  assert.equal(r.md[0].md, "# Plan\n\n<img src=x onerror=alert(1)>\n", "the file's text goes in as is: raw_html(false) is what makes the tag text");
  assert.equal(r.md[0].rawHtml, false);
  assert.equal(r.md[0].selectable, true);
  for (const x of ["Read-only", "Copy path", "Open in Finder", "plan.md", "drover-herdr"]) assert.ok(r.texts.includes(x), x);
});

test("read-only: nothing is ever written and the page runs no command but the helper's scan and read, and the Finder reveal", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/plan.md", cx);
  await until(() => view.text != null, "read done");
  view.reveal(cx);
  assert.deepEqual(writes, []);
  assert.deepEqual([...new Set(execs.map((e) => `${e[0]} ${e[1]}`))].sort(), [`${BIN} read`, `${BIN} scan`, "open -R"].sort());
  assert.deepEqual(execs.find((e) => e[0] === "open"), ["open", "-R", `${ROOT}/P-HERD/ui-v2/plan.md`]);
});

test("Copy path copies the absolute path; a path that is not a safe rel is refused (select, reveal and read)", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/plan.md", cx);
  view.copyPath(cx);
  assert.equal(cx.clip, `${ROOT}/P-HERD/ui-v2/plan.md`);
  const before = execs.length;
  view.select("../../etc/passwd.md", cx);
  view.select("/abs.md", cx);
  view.select("P-HERD/not-in-the-scan.md", cx);
  assert.equal(view.selected, "P-HERD/ui-v2/plan.md");
  assert.equal(execs.length, before);
});

test("Refresh scans again and keeps the selection; a file gone after a rescan clears the reader", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/plan.md", cx);
  await until(() => view.text != null, "read done");
  scanFiles = [...FILES, { rel: "P-HERD/new.md", size: 3, mtime: NOW + 5 }];
  view.refresh(cx);
  await until(() => view.index.files.length === 5, "rescanned");
  assert.equal(execs.filter((e) => e[1] === "scan").length, 2);
  assert.equal(view.selected, "P-HERD/ui-v2/plan.md");
  scanFiles = FILES.slice(2);
  view.refresh(cx);
  await until(() => view.index.files.length === 2, "rescanned again");
  assert.equal(view.selected, null);
  assert.equal(render(view, cx).md.length, 0);
});

test("a failed Refresh after a good scan keeps the list and shows the error", async () => {
  const { view, cx } = await mount();
  const exec = host.exec;
  host.exec = async (cmd, args) => (args[0] === "scan" ? { code: 2, stdout: "", stderr: "disk gone" } : exec(cmd, args));
  view.refresh(cx);
  await until(() => view.scanError, "refresh failed");
  const r = render(view, cx);
  assert.ok(r.texts.some((x) => x.includes("Could not refresh") && x.includes("disk gone")), r.texts.join("|"));
  assert.ok(r.texts.includes("drover-herdr"), "the previous list stays");
  host.exec = exec; view.refresh(cx);
  await until(() => !view.scanError, "recovered");
  assert.ok(!render(view, cx).texts.some((x) => x.includes("Could not refresh")));
});

test("a slow read of an earlier file never replaces a newer selection", async () => {
  const { view, cx } = await mount();
  let release; const gate = new Promise((r) => { release = r; });
  const exec = host.exec;
  host.exec = async (cmd, args) => (cmd === BIN && args[0] === "read" && args[3] === "P-HERD/ui-v2/plan.md" ? (await gate, exec(cmd, args)) : exec(cmd, args));
  texts["P-HERD/ui-v2/design.md"] = { text: "second", truncated: false, size: 6 };
  view.select("P-HERD/ui-v2/plan.md", cx);
  view.select("P-HERD/ui-v2/design.md", cx);
  await until(() => view.text === "second", "newer read");
  release(); await gate; await new Promise((r) => setTimeout(r, 5));
  assert.equal(view.text, "second");
});

test("an unreadable file shows a message, not a crash; a truncated read says so", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/design.md", cx); // texts has no entry: the helper answers null
  await until(() => view.error != null, "read failed");
  assert.match(render(view, cx).texts.join("|"), /Could not read this file/);
  texts["P-HERD/ui-v2/design.md"] = { text: "partial", truncated: true, size: 999999 };
  view.select("P-HERD/lane-T-1.md", cx); view.select("P-HERD/ui-v2/design.md", cx);
  await until(() => view.text === "partial", "read");
  assert.match(render(view, cx).texts.join("|"), /Showing the first 256 KB/);
});

test("the filter narrows and highlights; the selected file stays pinned with 'Hidden by the filter'", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/plan.md", cx);
  await until(() => view.text != null, "read done");
  view.input.set_value("lane"); view.input.handlers.change?.({}, cx);
  const r = render(view, cx);
  assert.ok(r.texts.includes("1 match"), r.texts.join("|"));
  assert.ok(r.texts.includes("Hidden by the filter"));
  assert.ok(r.texts.includes("selected · ui-v2/"));
  assert.ok(r.md.length === 1, "the reader still shows the selected file");
});

test("the project and order chips are controlled Popovers below their triggers; the triggers stay keyboard-focusable and own no click cycling", async () => {
  const { view, cx } = await mount();
  const r = render(view, cx);
  for (const name of ["project", "order"]) {
    const pop = popover(r, name);
    assert.ok(pop, `pop-${name} is a Popover`);
    assert.match(pop.args.anchor?.[0] ?? "", /^top_/, `${name} opens below its trigger`);
    assert.deepEqual(pop.args.open, [false], `${name} starts closed`);
    assert.ok(pop.calls.includes("on_open_change"), `${name} reports trigger, outside-press and Escape changes`);
    assert.equal(find(r.root[NODE], `${name}-menu`), null, `${name} builds no menu while closed`);
    const trig = find(r.root[NODE], `chip-${name}`);
    assert.ok(trig, `chip-${name} remains the trigger`);
    assert.ok(!trig.calls.includes("on_click"), `${name}: Popover owns the press; no click-cycle handler remains`);
    assert.ok(trig.calls.includes("tab_index"), `${name}: keyboard focus can reach the trigger`);
    assert.deepEqual(trig.args.role, ["button"], `${name}: trigger keeps button semantics`);
  }
});

test("the project popover lists All projects and each scanned project by friendly name; selecting one filters and closes, and All projects clears the filter", async () => {
  const { view, cx } = await mount();
  let r = openPopover(view, cx, "project");
  assert.ok(find(r.root[NODE], "project-menu"), "the project menu renders");
  for (const text of ["All projects", "drover-herdr", "No project"]) assert.ok(r.texts.includes(text), text);
  assert.ok(find(r.root[NODE], "project-option-all-active"), "All projects starts active");
  assert.equal(find(r.root[NODE], "project-option-P-HERD-active"), null, "an inactive project has no active marker");

  find(r.root[NODE], "project-option-P-HERD").args.on_click[0]({}, cx);
  assert.equal(view.only, "P-HERD");
  assert.equal(view.pop, null, "selecting closes the popover");
  r = render(view, cx);
  assert.equal(find(r.root[NODE], "project-menu"), null);
  assert.ok(r.texts.includes("drover-herdr ▾"), "the trigger shows the selection");

  r = openPopover(view, cx, "project");
  assert.ok(find(r.root[NODE], "project-option-P-HERD-active"), "the selected project is marked active");
  find(r.root[NODE], "project-option-all").args.on_click[0]({}, cx);
  assert.equal(view.only, null);
  assert.equal(view.pop, null);
  assert.ok(render(view, cx).texts.includes("All projects ▾"));
});

test("the order popover lists every supported order; selecting one sorts and closes, with the active indicator on the current order", async () => {
  const { view, cx } = await mount();
  let r = openPopover(view, cx, "order");
  assert.ok(find(r.root[NODE], "order-menu"), "the order menu renders");
  for (const text of ["Newest first", "Name A–Z"]) assert.ok(r.texts.includes(text), text);
  assert.ok(find(r.root[NODE], "order-option-newest-active"), "Newest first starts active");
  assert.equal(find(r.root[NODE], "order-option-name-active"), null);

  find(r.root[NODE], "order-option-name").args.on_click[0]({}, cx);
  assert.equal(view.order, "name");
  assert.equal(view.pop, null, "selecting closes the popover");
  r = render(view, cx);
  assert.equal(find(r.root[NODE], "order-menu"), null);
  assert.ok(r.texts.includes("Name A–Z ▾"), "the trigger shows the selection");

  r = openPopover(view, cx, "order");
  assert.ok(find(r.root[NODE], "order-option-name-active"), "the selected order is marked active");
  assert.equal(find(r.root[NODE], "order-option-newest-active"), null);
});

test("an open filter menu owns keyboard focus and its rows are listbox options, not separately tabbed buttons", async () => {
  const { view, cx } = await mount();
  for (const [name, menuId, rowId] of [["project", "project-menu", "project-option-all"], ["order", "order-menu", "order-option-newest"]]) {
    const r = openPopover(view, cx, name);
    assert.equal(popover(r, name).args.track_focus?.[0], view.menuFocus, `${name}: opening focus goes to the menu`);
    const menu = find(r.root[NODE], menuId);
    assert.equal(menu.args.track_focus?.[0], view.menuFocus, `${name}: the menu tracks that focus`);
    assert.ok(menu.calls.includes("on_key_down"), `${name}: Up/Down/Enter are handled`);
    const row = find(r.root[NODE], rowId);
    assert.deepEqual(row.args.role, ["list_box_option"], `${name}: rows carry option semantics`);
    assert.ok(!row.calls.includes("tab_index"), `${name}: arrow keys move inside one menu focus, not tab stops`);
    popover(r, name).args.on_open_change[0](false, cx);
  }
});

test("opening a filter menu focuses it and starts the highlight on the active choice", async () => {
  const { view, cx } = await mount();
  assert.equal(cx.focuses ?? 0, 0);
  let r = openPopover(view, cx, "order");
  assert.equal(cx.focuses, 1, "opening puts keyboard focus on the menu even when the press was a click");
  assert.ok(find(r.root[NODE], "order-option-newest").calls.includes("aria_active_descendant"), "the active default order starts highlighted");

  find(r.root[NODE], "order-option-name").args.on_click[0]({}, cx);
  assert.equal(view.order, "name");
  r = openPopover(view, cx, "order");
  assert.equal(cx.focuses, 2, "reopening focuses the menu again");
  assert.ok(find(r.root[NODE], "order-option-name").calls.includes("aria_active_descendant"), "the current order starts highlighted");
  assert.ok(!find(r.root[NODE], "order-option-newest").calls.includes("aria_active_descendant"), "row 0 is not highlighted over the current order");

  r = openPopover(view, cx, "project");
  assert.equal(cx.focuses, 3);
  find(r.root[NODE], "project-option-P-HERD").args.on_click[0]({}, cx);
  assert.equal(view.only, "P-HERD");
  r = openPopover(view, cx, "project");
  assert.equal(cx.focuses, 4);
  assert.ok(find(r.root[NODE], "project-option-P-HERD").calls.includes("aria_active_descendant"), "the current project starts highlighted");
  assert.ok(!find(r.root[NODE], "project-option-all").calls.includes("aria_active_descendant"), "All projects is not highlighted over the current project");
});

test("the project menu caps its height and scrolls every project option", async () => {
  setup();
  scanFiles = Array.from({ length: 60 }, (_, i) => ({ rel: `P-${String(i).padStart(2, "0")}/f.md`, size: 10, mtime: NOW - i * 1000 }));
  const { view, cx } = await mount();
  const r = openPopover(view, cx, "project");
  const menu = find(r.root[NODE], "project-menu");
  assert.equal(typeof menu.args.max_h?.[0], "number", "the project menu has a maximum height");
  const items = find(r.root[NODE], "project-items");
  assert.ok(items, "the project rows live in their own items container");
  assert.ok(items.calls.includes("overflow_y_scrollbar"), "the project rows scroll inside the capped menu");
  assert.ok(items.calls.includes("min_h"), "the scroll container can shrink inside the capped menu");
  assert.ok(view.menuScroll, "the menu scroll position has a handle");
  assert.equal(items.args.track_scroll?.[0], view.menuScroll, "keyboard navigation can reveal rows in the scroll container");
  const low = find(r.root[NODE], "project-option-P-59");
  assert.ok(low, "even the lowest of many projects is in the scrollable list");
  assert.ok(low.calls.includes("flex_none"), "rows keep their height so the list scrolls instead of squeezing");
});

test("moving the filter menu highlight reveals it in the scrollable rows", async () => {
  setup();
  scanFiles = Array.from({ length: 60 }, (_, i) => ({ rel: `P-${String(i).padStart(2, "0")}/f.md`, size: 10, mtime: NOW - i * 1000 }));
  const { view, cx } = await mount();
  globalThis.__scrolls = [];
  let r = openPopover(view, cx, "project");
  find(r.root[NODE], "project-menu").args.on_key_down[0]({ key: "down" }, cx);
  assert.equal(globalThis.__scrolls.at(-1), 2, "Down reveals project row 1 (after the separator child)");

  r = openPopover(view, cx, "order");
  globalThis.__scrolls = [];
  find(r.root[NODE], "order-menu").args.on_key_down[0]({ key: "down" }, cx);
  assert.equal(globalThis.__scrolls.at(-1), 1, "Down reveals the second order row");
  globalThis.__scrolls = undefined;
});

test("Up and Down move the filter menu highlight with wraparound, Enter picks the highlighted option, and Escape closes", async () => {
  const { view, cx } = await mount();
  let r = openPopover(view, cx, "order");
  assert.ok(find(r.root[NODE], "order-option-newest").calls.includes("aria_active_descendant"), "the first order starts highlighted");
  find(r.root[NODE], "order-menu").args.on_key_down[0]({ key: "down" }, cx);
  r = render(view, cx);
  assert.ok(find(r.root[NODE], "order-option-name").calls.includes("aria_active_descendant"), "Down highlights Name A–Z");
  find(r.root[NODE], "order-menu").args.on_key_down[0]({ key: "enter" }, cx);
  assert.equal(view.order, "name");
  assert.equal(view.pop, null, "Enter picks and closes");

  r = openPopover(view, cx, "project");
  find(r.root[NODE], "project-menu").args.on_key_down[0]({ key: "up" }, cx);
  r = render(view, cx);
  assert.ok(find(r.root[NODE], "project-option-_free").calls.includes("aria_active_descendant"), "Up wraps to the last project option");
  find(r.root[NODE], "project-menu").args.on_key_down[0]({ key: "enter" }, cx);
  assert.equal(view.only, "_free");
  assert.equal(view.pop, null);

  r = openPopover(view, cx, "project");
  find(r.root[NODE], "project-menu").args.on_key_down[0]({ key: "escape" }, cx);
  assert.equal(view.pop, null, "Escape in the menu closes it");
});

test("outside press or Escape closes a filter popover; opening one closes the other and a stale close does not reopen or clear the new one", async () => {
  const { view, cx } = await mount();
  let r = openPopover(view, cx, "project");
  assert.equal(view.pop, "project");
  popover(r, "project").args.on_open_change[0](false, cx);
  assert.equal(view.pop, null, "outside press / Escape closes");
  assert.equal(find(render(view, cx).root[NODE], "project-menu"), null);

  r = openPopover(view, cx, "project");
  popover(r, "order").args.on_open_change[0](true, cx);
  assert.equal(view.pop, "order", "opening order replaces project");
  popover(r, "project").args.on_open_change[0](false, cx);
  assert.equal(view.pop, "order", "the old popover's close is stale and ignored");
  r = render(view, cx);
  assert.deepEqual(popover(r, "project").args.open, [false]);
  assert.deepEqual(popover(r, "order").args.open, [true]);
  assert.equal(find(r.root[NODE], "project-menu"), null);
  assert.ok(find(r.root[NODE], "order-menu"));
});

test("the project popover handles scanning and an empty scan without losing All projects", async () => {
  const timers = [];
  const cx = { notify() {}, spawn: (fn) => fn(cx), timer: { every: (...a) => timers.push(a), after() {} }, write_to_clipboard() {}, focus_handle: () => ({ focus: () => { cx.focuses = (cx.focuses ?? 0) + 1; } }) };
  const view = new Artifacts(); view.init({}, cx);
  popover(render(view, cx), "project").args.on_open_change[0](true, cx);
  let r = render(view, cx);
  assert.ok(r.texts.includes("Scanning projects…"), r.texts.join("|"));
  assert.ok(find(r.root[NODE], "project-option-all"), "All projects is still available while scanning");
  await until(() => view.index, "scan done");

  setup();
  scanFiles = [];
  const empty = await mount();
  r = openPopover(empty.view, empty.cx, "project");
  assert.ok(r.texts.includes("All projects"));
  assert.ok(r.texts.includes("No projects found"), r.texts.join("|"));
});

test("2,050 files open: one scan, a folded render makes few rows and stays under the budget", async () => {
  setup();
  scanFiles = Array.from({ length: 2050 }, (_, i) => ({ rel: `P-${i % 7}/d${i % 41}/f${i}.md`, size: 100, mtime: NOW - i * 1000 }));
  const { view, cx } = await mount();
  const t0 = performance.now();
  const r = render(view, cx);
  assert.ok(performance.now() - t0 < 100, `${performance.now() - t0} ms`);
  assert.ok(r.ids.filter((i) => i.startsWith("row-")).length < 60);
  assert.ok(r.texts.includes("2,050 Markdown files · 0 projects + 7 other"));
});

test("the source: raw HTML stays off, no write API, no fs, no eval", () => {
  const src = readFileSync(new URL("../drover-artifacts/main.js", import.meta.url), "utf8");
  assert.match(src, /\.raw_html\(false\)/);
  assert.doesNotMatch(src, /writeTextFile|fs\/promises|TextView\.html|\beval\(|new Function|setShared|\.html\(/);
});

const walk = (n, out = []) => { if (!n) return out; out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };

test("gpui-kit arg & layout check: no bare flex_shrink() without a number; files and reader panes fill height with populated groups, files, selection and reader", async () => {
  const { view, cx } = await mount();
  view.select("P-HERD/ui-v2/plan.md", cx);
  await until(() => view.text != null, "read done");
  const r = render(view, cx);
  const nodes = walk(r.root[NODE]);
  for (const n of nodes) {
    if (n.calls.includes("flex_shrink")) {
      assert.equal(typeof n.args.flex_shrink?.[0], "number", "flex_shrink(value) requires a numeric argument");
      assert.ok(Number.isFinite(n.args.flex_shrink[0]), "flex_shrink(value) must be finite");
    }
  }
  const filesPane = nodes.find((n) => n.id === "files");
  const readerPane = nodes.find((n) => n.id === "reader");
  assert.ok(filesPane?.calls.includes("h_full"), "files pane must stretch h_full so filter/header never float mid-page");
  assert.ok(readerPane?.calls.includes("h_full"), "reader pane must stretch h_full");
  assert.ok(r.ids.includes("row-P-HERD"), "project group row rendered");
  assert.ok(r.ids.includes("row-P-HERD/ui-v2/plan.md"), "selected file row rendered");
  assert.equal(r.md.length, 1, "reader markdown rendered");
});

test("malformed scan entries (null, NaN/Infinity/negative/non-numeric size or mtime, non-array files) never crash buildIndex/buildPage/render and valid files still render", async () => {
  const { buildIndex, buildPage, readerHead } = await import("../_lib/artifactspage.js");
  assert.doesNotThrow(() => buildIndex(null));
  assert.doesNotThrow(() => buildIndex("not-an-array"));
  assert.doesNotThrow(() => buildPage(null, { now: NOW }));
  const badIdx = buildIndex([
    null,
    undefined,
    42,
    {},
    { rel: 123, size: "bad", mtime: "bad" },
    { rel: "P-HERD/ui-v2/bad-nums.md", size: Infinity, mtime: NaN },
    { rel: "P-HERD/ui-v2/neg-nums.md", size: -50, mtime: Infinity },
    { rel: "P-HERD/ui-v2/good.md", size: 256, mtime: NOW },
  ]);
  const badPg = buildPage(badIdx, { projects: [null, {}, { id: "P-HERD", name: "drover-herdr" }], now: NOW });
  assert.ok(badPg.rows.some((row) => row.rel === "P-HERD/ui-v2/good.md"), "valid file row built");
  for (const row of badPg.rows) {
    assert.ok(!String(row.meta ?? "").includes("NaN") && !String(row.meta ?? "").includes("undefined"), `bad meta: ${row.meta}`);
  }
  const badHead = readerHead(badIdx.byRel.get("P-HERD/ui-v2/bad-nums.md"), [], NOW);
  assert.ok(!badHead.size.includes("Infinity") && !badHead.size.includes("NaN"), `bad size: ${badHead.size}`);
  assert.ok(!badHead.when.includes("NaN") && !badHead.when.includes("undefined"), `bad when: ${badHead.when}`);

  setup();
  scanFiles = [null, "bad", {}, { rel: "P-HERD/ui-v2/bad-nums.md", size: Infinity, mtime: NaN }, { rel: "P-HERD/ui-v2/plan.md", size: 1900, mtime: NOW }];
  const { view, cx } = await mount();
  let r;
  assert.doesNotThrow(() => { r = render(view, cx); });
  assert.ok(r.ids.includes("row-P-HERD/ui-v2/plan.md"), "valid file still renders");
  assert.ok(!r.texts.some((x) => x.includes("NaN") || x.includes("Infinity")), "no NaN/Infinity in rendered text");
});
