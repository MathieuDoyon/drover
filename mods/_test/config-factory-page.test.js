// F5 (T-MXTQGZ4E3W4): the Squads & factory page of the drover-config dialog against a fake host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: { overlay: "o1" }, state: {}, notified: [], readTextFile: async () => null, appHome: "/h", home: "/h" };
const { default: Config } = await import(new URL("../drover-config/main.js", import.meta.url).href);
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);
const { SCHEMA } = await import(new URL("../_lib/config-schema.js", import.meta.url).href);
const MODS = [...new Set(SCHEMA.map((f) => f.mod))];
const KEY = "drover.config";
const { DEFAULT_URL: URL_OK } = await import(new URL("../_lib/factory-settings.js", import.meta.url).href);

async function open({ saved } = {}) {
  const execs = [];
  globalThis.__host.state = { [KEY]: saved === undefined ? {} : { "drover-config": { factory_url: saved } } };
  globalThis.__host.exec = async (cmd, args) => { execs.push([cmd, ...args].join(" ")); return { code: 1, stdout: "", stderr: "" }; };
  const cx = { notify() {}, spawn(fn) { return Promise.resolve().then(() => fn(cx)); }, timer: { every() {} } };
  const view = new Config();
  view.init({}, cx);
  await until(() => MODS.every((m) => view.inherited.has(m)), "mod.json layers loaded");
  view.mod = "@factory";
  return { view, cx, execs };
}
const render = (view, cx) => { globalThis.__rec = { ids: [], texts: [], inputs: [], textareas: [] }; view.render(cx); const r = globalThis.__rec; globalThis.__rec = null; return r; };

test("first run: the page shows the prompt and the suggestion, and runs nothing", async () => {
  const { view, cx, execs } = await open();
  const r = render(view, cx);
  assert.ok(r.ids.includes("fx-page") && r.ids.includes("fx-check") && r.ids.includes("fx-suggest"));
  assert.ok(r.texts.some((t) => /No factory yet/.test(t)));
  assert.ok(r.texts.includes("Squads & factory") && r.texts.includes("Factory URL"));
  assert.equal(view.fxInput.value(), "");
  assert.equal(execs.length, 0);
});

test("General does not list the factory url as a row, and the page is its own left entry", async () => {
  const { view, cx } = await open();
  view.mod = "drover-config";
  const r = render(view, cx);
  assert.ok(!r.ids.includes("row-drover-config/factory_url"));
  assert.ok(r.ids.includes("mod-factory"));
});

test("Enter on a refused link shows the error state and starts no process", async () => {
  const { view, cx, execs } = await open();
  view.fxInput.set_value("http://github.com/a/b");
  view.fxInput.handlers.change({}, cx);
  await view.fxInput.handlers.submit({}, cx);
  await until(() => view.fx.view().status === "error", "error state");
  assert.equal(execs.length, 0);
  const r = render(view, cx);
  assert.ok(r.texts.some((t) => /Link not accepted/.test(t)));
  assert.equal(globalThis.__host.state[KEY]["drover-config"]?.factory_url, undefined, "a refused link is never saved");
});

test("Check on a good link runs only git, host lookups or cache preparation, never an agent, and an unreachable factory is not saved", async () => {
  const { view, cx, execs } = await open({ saved: URL_OK });
  assert.equal(view.fxInput.value(), URL_OK);
  assert.equal(execs.length, 0, "opening the page fetches nothing");
  await view.fxCheck(cx);
  assert.equal(view.fx.view().status, "unavailable");
  assert.ok(execs.length > 0);
  for (const e of execs) assert.match(e, /^(env -i |git config |dscacheutil |getent |sleep |mkdir )/, e);
  assert.ok(!execs.some((e) => /hc |drover |agent/.test(e.split(" git ")[0])), "no launch");
  const r = render(view, cx);
  assert.ok(r.texts.some((t) => /Not reachable/.test(t)));
  assert.equal(r.ids.includes("fx-suggest"), false);
});

test("a found factory saves the url to drover.config", async () => {
  const { view, cx } = await open();
  view.fx = { check: async () => {}, choose: async () => {}, view: () => ({ saveUrl: URL_OK, status: "fresh" }) };
  await view.fxCheck(cx);
  assert.equal(globalThis.__host.state[KEY]["drover-config"].factory_url, URL_OK);
});

// An event handler: its cx is dead once the handler returns; spawn gives the work a live context (the editor.test.js pattern).
function click(fn, errors, work) {
  let alive = true;
  const stale = () => { if (!alive) throw new Error("stale cx: event cx used after the handler returned"); };
  const cx = {
    notify: stale,
    spawn: (job) => { stale(); const p = Promise.resolve().then(() => job({ notify() { live.n++; } })).catch((e) => errors.push(e)); work.push(p); },
  };
  try { fn(cx); } finally { alive = false; }
}
const live = { n: 0 };

for (const how of ["click", "Enter"]) {
  test(`${how} on Check: the completion repaint uses a live context, never the expired event one`, async () => {
    const { view } = await open({ saved: URL_OK });
    const errors = [], work = [];
    let release;
    view.fx = { check: () => new Promise((r) => { release = r; }), choose: async () => {}, view: () => ({ saveUrl: null, status: "loading" }) };
    live.n = 0;
    click((cx) => (how === "click" ? view.fxCheck(cx) : view.fxInput.handlers.submit({}, cx)), errors, work);
    release();
    await Promise.all(work);
    await until(() => live.n > 0, "completion repainted through the live context");
    assert.deepEqual(errors, []);
  });
}

test("choosing a reading repaints through a live context too", async () => {
  const { view } = await open({ saved: URL_OK });
  const errors = [], work = [];
  view.fx = { check: async () => {}, choose: async () => {}, view: () => ({ saveUrl: null, status: "fresh" }) };
  live.n = 0;
  click((cx) => view.fxChoose(0, cx), errors, work);
  await Promise.all(work);
  await until(() => live.n > 0, "repainted");
  assert.deepEqual(errors, []);
});

test("stale-empty renders as offline with its reason and time, not as 'Nothing found'", async () => {
  const { view, cx } = await open({ saved: URL_OK });
  view.fx = { view: () => ({ status: "stale", label: "Offline, last copy", icon: "◷", count: { agents: 0, squads: 0 }, checkedAt: 1000, message: "The factory host could not be reached (offline or DNS).", fields: null, saveUrl: null, url: URL_OK }) };
  const r = render(view, cx);
  assert.ok(r.texts.some((t) => /Offline, last copy/.test(t) && /last fetched/.test(t) && /offline or DNS/.test(t)), r.texts.join("|"));
  assert.ok(!r.texts.some((t) => /Nothing found/.test(t)));
});

test("an ambiguous choice row names the repo as well as the branch and folder", async () => {
  const { view, cx } = await open({ saved: URL_OK });
  view.fx = { view: () => ({ status: "ambiguous", label: "Choose one", icon: "?", count: null, checkedAt: null, message: "", fields: null, saveUrl: null, url: URL_OK, candidates: [{ repo: "grp/sub", branch: "main", folder: "x" }, { repo: "grp", branch: "sub", folder: "x" }] }) };
  const r = render(view, cx);
  assert.ok(r.texts.some((t) => t.includes("grp/sub") && t.includes("main")));
  assert.ok(r.texts.some((t) => t.includes("grp") && !t.includes("grp/sub") && t.includes("sub")));
});

test("opening drover-config with props.tab === '@factory' lands directly on Squads & factory", async () => {
  globalThis.__host.props = { overlay: "o1", tab: "@factory" };
  globalThis.__host.state = { [KEY]: {} };
  const cx = { notify() {}, spawn(fn) { return Promise.resolve().then(() => fn(cx)); }, timer: { every() {} } };
  const view = new Config();
  view.init({}, cx);
  await until(() => MODS.every((m) => view.inherited.has(m)), "mod.json layers loaded");
  const r = render(view, cx);
  assert.ok(r.ids.includes("fx-page"));
  globalThis.__host.props = { overlay: "o1" };
});

test("Check syncs fxInput and persists factory_url to drover.config even when inherited mod.json matches", async () => {
  const { parseUrl } = await import(new URL("../_lib/factory.js", import.meta.url).href);
  const { createFactorySettings } = await import(new URL("../_lib/factory-settings.js", import.meta.url).href);
  const { view, cx } = await open();
  view.inherited.set("drover-config", { factory_url: URL_OK });
  view.fx = createFactorySettings({
    parseUrl,
    saved: "",
    refresh: async () => ({ state: "fresh", count: { agents: 13, squads: 5 }, fetchedAt: 1000, commit: "a".repeat(40) }),
  });
  // Input value set without firing a change event: Check still picks it up and writes shared drover.config.
  view.fxInput.set_value(URL_OK);
  await view.fxCheck(cx);
  assert.equal(view.fx.view().status, "fresh");
  assert.equal(globalThis.__host.state[KEY]["drover-config"]?.factory_url, URL_OK);
});
