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
  const cx = { notify() {}, spawn: (fn) => fn(cx), timer: { every: (...a) => timers.push(a), after() {} }, write_to_clipboard: (t) => { cx.clip = t; }, focus_handle: () => ({}) };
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
