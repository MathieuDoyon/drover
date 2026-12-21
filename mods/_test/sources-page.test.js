// FP5 Sources page (T-MXTPTGIHA1S): one page, a GitHub | Jira switch with counts, the last choice kept, the artboard's table. The model has its own tests (_lib/sourcespage.test.js).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const H = globalThis.__host = { props: {}, state: {}, notified: [], theme: new Proxy({}, { get: (_t, k) => String(k) }), readTextFile: async () => null, exec: async () => ({ code: 0, stdout: "[]", stderr: "" }), appHome: "/h", home: "/h", layout: null, run: (...a) => ran.push(a) };
const { sourceList, restoreTab, countOf, goTab, offSource, onPage } = await import("../_lib/sourcelist.js");
const { default: GitHub } = await import(new URL("../drover-github/main.js", import.meta.url).href);
const { default: Jira } = await import(new URL("../drover-jira/main.js", import.meta.url).href);
const C = await import("../_lib/config.js");
const { InputState } = await import("./stubs/gpui-base.js");
const cx = { notify() {}, stop_propagation() {} };
let ran;
const walk = (n, out = []) => { out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
const shippedLayout = () => JSON.parse(readFileSync(new URL("../_layouts/drover.json", import.meta.url), "utf8"));
const ITEMS = [
  { id: "u171", key: "o/r#171", repo: "o/r", title: "Drover UI v2", labels: ["epic", "ui"], updated: Date.now() - 3600000, url: "https://x/171", state: "OPEN", pr: false },
  { id: "u168", key: "o/r#168", repo: "o/r", title: "Wakeups edit", labels: ["wakeups"], updated: Date.now() - 86400000, url: "https://x/168", state: "OPEN", pr: false },
];
const draw = (kind, o = {}) => {
  globalThis.__rec = { ids: [], texts: [] };
  try {
    const root = sourceList({ mod: `drover-${kind}`, kind, page: true, counts: { github: 23, jira: 11 }, items: ITEMS, at: Date.now() - 120000, input: InputState.new({}), tags: () => [kind], onRefresh: () => ran.push("refresh"), ...o })[NODE];
    return { root, ids: [...globalThis.__rec.ids], texts: [...globalThis.__rec.texts] };
  } finally { globalThis.__rec = undefined; }
};
const nodeOf = (o, id) => walk(o.root).find((n) => n.id === id);
const patchInput = (input) => {
  input.tokens = [];
  input.content = () => ({ text: input.v, tokens: input.tokens });
  input.set_value = (v) => { if (typeof v === "string") { input.v = v; input.tokens = []; } else { input.v = v.text; input.tokens = v.tokens; } };
  input.replace_range_with_token = () => {};
};
beforeEach(() => { C.resetCache(); ran = []; H.props = {}; H.state = { "drover.tasks": [{ id: "T-9", title: "x", source: { kind: "github", id: "u171", url: "https://x/171" } }] }; H.layout = { id: "root", children: [{ id: "sources-body", type: "stack", active: "sources-github", children: [] }] }; });

test("header: Sources, the switch with both counts and the open one pressed, Refreshed text, Refresh, Drover sidebar button", () => {
  const o = draw("github");
  assert.ok(o.texts.includes("Sources") && o.texts.includes("GitHub · 23") && o.texts.includes("Jira · 11") && o.texts.includes("Refreshed 2 min ago") && o.texts.includes("Refresh"));
  assert.deepEqual(nodeOf(o, "tab-github").args.pressed, [true]);
  assert.deepEqual(nodeOf(o, "tab-jira").args.pressed, [false]);
  assert.deepEqual(nodeOf(o, "tab-jira").args.accessibility_label, ["Jira · 11"]);
  assert.ok(o.ids.includes("drover-sidebar"));
});

test("both sources are reachable: a click on the other tab selects its child of the stack and keeps the choice", () => {
  const o = draw("github");
  nodeOf(o, "tab-jira").args.on_change[0](true, cx);
  assert.deepEqual(ran, [["layout.select", { stack: "sources-body", child: "sources-jira" }]]);
  assert.equal(H.state["drover.sources.tab"], "jira");
  goTab("github");
  assert.equal(H.state["drover.sources.tab"], "github");
});

test("the last choice is kept: a saved Jira choice selects the Jira child once; the saved open one does nothing", () => {
  H.state["drover.sources.tab"] = "jira";
  restoreTab("github", true);
  assert.deepEqual(ran, [["layout.select", { stack: "sources-body", child: "sources-jira" }]]);
  ran = []; restoreTab("jira", true);
  assert.deepEqual(ran, []);
  H.layout.children[0].active = "sources-jira"; restoreTab("github", true);
  assert.deepEqual(ran, []);
  H.state["drover.sources.tab"] = "junk"; H.layout.children[0].active = "sources-jira"; restoreTab("jira", true);
  assert.deepEqual(ran, [["layout.select", { stack: "sources-body", child: "sources-github" }]]);
});

test("real Herdr contract: init receives undefined and the layout block props come from herdr props()", () => {
  H.props = { page: "sources" };
  H.layout = shippedLayout();
  H.state["drover.config"] = { "drover-github": { enabled: true }, "drover-jira": { enabled: true } };
  assert.equal(onPage(), true, "onPage reads herdr props() and finds the stack in the shipped layout tree");
  const cx = { notify() {}, spawn() {}, stop_propagation() {}, timer: { every() {}, after() {} } };
  const origNew = InputState.new;
  InputState.new = function (o) { const input = origNew.call(this, o); patchInput(input); return input; };
  const drawView = (view) => {
    globalThis.__rec = { ids: [], texts: [] };
    try { view.render(cx); return { ids: [...globalThis.__rec.ids], texts: [...globalThis.__rec.texts] }; }
    finally { globalThis.__rec = undefined; }
  };
  try {
    for (const Screen of [GitHub, Jira]) {
      const view = new Screen();
      view.init(undefined, cx);
      const o = drawView(view);
      assert.ok(o.ids.includes("source-tabs"), `${Screen.name} must render the Sources switch`);
    }
    H.props = {};
    const direct = new GitHub();
    direct.init(undefined, cx);
    assert.ok(!drawView(direct).ids.includes("source-tabs"), "a direct tab has no page prop");
  } finally { InputState.new = origNew; }
});

test("the count of the other source is read from its snapshot", () => {
  H.state["drover.jira.snapshot"] = { items: [{}, {}, {}] };
  assert.equal(countOf("drover.jira.snapshot"), 3);
  assert.equal(countOf("drover.github.snapshot"), 0);
});

test("table: the artboard's five columns; a row per issue with Issue, Title, Labels, Updated; linked card or + Add to board", () => {
  const o = draw("github");
  for (const h of ["Issue", "Title", "Labels", "Updated", "On board"]) assert.ok(o.texts.includes(h), h);
  assert.ok(o.texts.includes("#171") && o.texts.includes("epic, ui") && o.texts.includes("today") && o.texts.includes("yesterday"));
  assert.ok(o.ids.includes("c-u171") && o.texts.includes("Linked · T-9"));
  assert.ok(o.ids.includes("a-u168") && o.texts.includes("+ Add to board") && !o.ids.includes("a-u171"));
});

test("query row: the Query label, the field, and 'Last filters restored' only when a saved query was restored", () => {
  assert.ok(draw("github", { restored: true }).texts.includes("Last filters restored"));
  const o = draw("github", { restored: false });
  assert.ok(o.texts.includes("Query") && !o.texts.includes("Last filters restored"));
});

test("empty states: loading, never loaded, and the tab's own sentence", () => {
  assert.ok(draw("jira", { items: [], loading: true }).texts.includes("Loading…"));
  assert.ok(draw("jira", { items: [], empty: "" }).texts.some((x) => /Jira/.test(x)));
  assert.ok(draw("github", { items: [], empty: "Nothing matches." }).texts.includes("Nothing matches."));
});

test("outside the full page there is no switch: a direct tab or legacy split carries no page prop, even with Full pages ON and the stack in the layout", () => {
  H.props = { page: "sources" };
  assert.equal(onPage(), true, "the real contract: no init argument, props in the host binding");
  for (const p of [undefined, null, {}, { page: "work" }, { slot: "x" }]) { H.props = p; assert.equal(onPage(), false); }
  H.props = { page: "sources" };
  H.layout = { id: "root", children: [] };
  assert.equal(onPage(), false); // another layout: no stack to switch
  H.layout = { id: "root", children: [{ id: "sources-body", type: "stack", active: "sources-github", children: [] }] };
  const o = draw("jira", { page: false });
  assert.ok(o.texts.includes("Jira") && !o.texts.includes("Sources") && !o.ids.includes("tab-github"));
  H.state["drover.sources.tab"] = "github";
  restoreTab("jira", false);
  assert.deepEqual(ran, []);
});

test("a source switched off keeps the switch above its stub, so the enabled companion stays reachable", () => {
  globalThis.__rec = { ids: [], texts: [] };
  try {
    const root = offSource({ mod: "drover-github", kind: "github", counts: { github: 0, jira: 4 }, stub: "STUB", page: true })[NODE];
    const o = { root, ids: [...globalThis.__rec.ids], texts: [...globalThis.__rec.texts] };
    assert.ok(o.texts.includes("Jira · 4") && o.texts.includes("STUB"));
    nodeOf(o, "tab-jira").args.on_change[0](true, cx);
    assert.deepEqual(ran, [["layout.select", { stack: "sources-body", child: "sources-jira" }]]);
  } finally { globalThis.__rec = undefined; }
});

test("several repositories: each row shows owner/repo#N", () => {
  const items = [{ ...ITEMS[0], key: "o/alpha#171", repo: "o/alpha" }, { ...ITEMS[1], key: "o/beta#171", repo: "o/beta" }];
  const o = draw("github", { items });
  assert.ok(o.texts.includes("o/alpha#171") && o.texts.includes("o/beta#171") && !o.texts.includes("#171"));
});
