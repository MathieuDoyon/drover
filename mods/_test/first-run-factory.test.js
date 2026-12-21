// F8 QA13 (T-MXTQH021C7Q): first-run factory URL prompt and the no-silent-seed install/profile rules.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const IO = await import("../_lib/io.js");
const { default: Agents } = await import("../drover-agents/main.js");
const { DEFAULT_URL } = await import("../_lib/factory-settings.js");
const C = await import("../_lib/config.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const { until, drain } = await import(new URL("./stubs/until.js", import.meta.url).href);

const AGENTS_KEY = "drover.agents", CONFIG_KEY = "drover.config";
const S = IO.factoryServices;
const real = { parse: S.parse, refresh: S.refresh, read: S.read, facts: S.facts, writeSouls: S.writeSouls, url: S.url, saveUrl: S.saveUrl, autoAt: S.autoAt };
const COMMIT = "a".repeat(40);
let host, opened, refreshed;

beforeEach(() => {
  C.resetCache(); C.setSettings("drover-agents", {});
  opened = []; refreshed = [];
  host = globalThis.__host = {
    props: {}, state: { "drover.projects": [], "drover.tasks": [], "drover.runs": [] }, notified: [], closeCalls: [],
    appHome: "/app", home: "/h", terminals: [], agents: [], panes: [], spaces: [],
    openOverlay: (o) => opened.push(o), closeOverlay() { host.closeCalls.push(1); },
    readTextFile: async () => null,
    exec: async () => ({ code: 1, stdout: "", stderr: "offline" }),
    hc: async () => {},
  };
  S.url = () => host.state[CONFIG_KEY]?.["drover-config"]?.factory_url ?? "";
  S.parse = (url) => url.startsWith("https://github.com/o/r/") ? { ok: true, host: "github.com", repo: "o/r", branch: "main", folder: "factory", defaultBranch: false, ambiguous: false } : url === DEFAULT_URL ? { ok: true, host: "github.com", repo: "default/repo", branch: "main", folder: "factory", defaultBranch: false, ambiguous: false } : { ok: false, message: "not a factory URL" };
  S.refresh = async (parsed, opts) => {
    refreshed.push({ parsed, opts });
    if (parsed.repo === "o/r") return { state: "fresh", count: { agents: 13, squads: 5 }, fetchedAt: 10, commit: COMMIT, resolved: parsed, files: { "factory.md": "---\nschema_version: 1\nname: \"x\"\n---\n" } };
    return { state: "unavailable", error: "offline", message: "The factory host could not be reached (offline or DNS)." };
  };
  S.read = async () => { throw new Error("read must not run before the dry run opens"); };
  S.autoAt = 0;
});
afterEach(() => Object.assign(S, real));

const mount = () => {
  const cx = { timer: { every() {}, after() {} }, notify() {}, stop_propagation() {}, spawn: (fn) => Promise.resolve().then(() => fn(cx)).catch((e) => { throw e; }) };
  const v = new Agents(); v.init({}, cx);
  return { v, cx };
};
const draw = (v, cx) => {
  globalThis.__rec = { ids: [], texts: [], inputs: [], textareas: [] };
  try { const root = v.render(cx); return { root: root[NODE], rec: globalThis.__rec }; } finally { globalThis.__rec = undefined; }
};
const findNode = (n, id) => (n.id === id ? n : n.kids.map((k) => findNode(k, id)).find(Boolean));
const click = async (root, id, cx) => {
  const n = findNode(root, id); assert.ok(n, `no element ${id}`);
  const f = n.args.on_click?.[0]; assert.equal(typeof f, "function", `${id} has no click handler`);
  await f({}, cx); await drain();
};

test("QA13 fresh profile: opening Squads seeds and imports nothing", () => {
  const { v, cx } = mount();
  draw(v, cx);
  assert.equal(host.state[AGENTS_KEY], undefined, "no herd is written for a fresh profile");
  assert.equal(host.state[CONFIG_KEY], undefined, "no factory URL is written before the person confirms");
});

test("QA13 upgraded, deliberately empty and corrupt profiles stay byte-for-byte untouched", () => {
  for (const saved of [
    { agents: [{ id: "mine", name: "Mine", command: "claude", instructions: "", version: 1 }], squads: [] },
    { agents: [], squads: [] },
    { agents: "corrupt", squads: [] },
    "corrupt",
  ]) {
    host.state[AGENTS_KEY] = saved;
    const before = typeof saved === "string" ? saved : JSON.stringify(saved);
    const { v, cx } = mount();
    assert.equal(findNode(draw(v, cx).root, "first-run-factory"), undefined, "a saved herd is not prompted over");
    const after = host.state[AGENTS_KEY];
    assert.equal(typeof after === "string" ? after : JSON.stringify(after), before);
  }
});

test("first-run prompt: no saved factory URL shows one prefilled prompt and fetches nothing by itself", () => {
  const { v, cx } = mount();
  const { root, rec } = draw(v, cx);
  assert.ok(findNode(root, "first-run-factory"), "the first-run panel is shown");
  assert.equal(v.firstRunInput?.value(), DEFAULT_URL, "the field is prefilled with the owner-approved default");
  assert.ok(rec.texts.some((t) => /nothing is imported/i.test(t)), "the prompt says nothing is imported");
  assert.deepEqual(refreshed, []);
});

test("first-run prompt: a saved factory URL means no prompt", () => {
  host.state[CONFIG_KEY] = { "drover-config": { factory_url: "https://github.com/o/r/tree/main/factory" } };
  const { v, cx } = mount();
  const { root } = draw(v, cx);
  assert.equal(findNode(root, "first-run-factory"), undefined);
});

test("first-run prompt: confirm checks and saves through the F5 path, then opens the F6 dry run without importing", async () => {
  host.state[CONFIG_KEY] = { "drover-config": { work_folder: "project" }, "drover-agents": { default_report: true } };
  const files = { "factory.md": "---\nschema_version: 1\nname: \"x\"\n---\n" };
  S.read = async () => ({ state: "fresh", count: { agents: 13, squads: 5 }, fetchedAt: 10, lastTry: 10, commit: COMMIT, files });
  const { v, cx } = mount();
  v.firstRunInput?.set_value("https://github.com/o/r/tree/main/factory");
  const shown = draw(v, cx);
  await click(shown.root, "fr-check", cx);
  await until(() => opened.length === 1, "the dry run opens");
  assert.equal(refreshed.length, 1);
  assert.equal(host.state[CONFIG_KEY]?.["drover-config"]?.factory_url, "https://github.com/o/r/tree/main/factory");
  assert.equal(host.state[CONFIG_KEY]?.["drover-config"]?.work_folder, "project", "other drover-config keys are preserved");
  assert.equal(host.state[CONFIG_KEY]?.["drover-agents"]?.default_report, true, "other mods' config keys are preserved");
  assert.equal(opened[0].mod, "drover-agents");
  assert.equal(opened[0].props?.factoryImport, true);
  assert.equal(host.state[AGENTS_KEY], undefined, "opening the dry run imports no agents or squads");
  await until(() => draw(v, cx).rec.texts.some((t) => t.includes("github.com/o/r · main · /factory")), "the factory bar shows the saved factory");
  const after = draw(v, cx);
  assert.ok(!after.rec.texts.includes("No factory set"), "the bar does not keep saying no factory is set after the first-run save");
});

test("first-run prompt: offline/unavailable writes nothing and opens no dry run", async () => {
  const { v, cx } = mount();
  const shown = draw(v, cx); // the prefilled default is the repo this stub leaves unavailable
  await click(shown.root, "fr-check", cx);
  await until(() => refreshed.length === 1, "the check ran");
  assert.equal(opened.length, 0);
  assert.equal(host.state[CONFIG_KEY], undefined);
  const after = draw(v, cx);
  assert.ok(after.rec.texts.some((t) => /not reachable|offline|could not be fetched/i.test(t)), "the failure is shown in place");
});

test("first-run prompt: an empty factory gets the Settings wording and saves nothing", async () => {
  S.refresh = async (parsed) => {
    refreshed.push({ parsed });
    return { state: "fresh", count: { agents: 0, squads: 0 }, fetchedAt: 10, commit: COMMIT, resolved: parsed, files: {} };
  };
  const { v, cx } = mount();
  const shown = draw(v, cx);
  await click(shown.root, "fr-check", cx);
  await until(() => refreshed.length === 1 && !v.firstRunBusy, "the check settles");
  const after = draw(v, cx);
  assert.ok(after.rec.texts.some((t) => /Nothing found: the folder has no squads or agents/.test(t)));
  assert.equal(host.state[CONFIG_KEY], undefined);
  assert.equal(opened.length, 0);
});

test("first-run prompt: an ambiguous link asks for the exact reading and saves nothing", async () => {
  S.refresh = async (parsed) => {
    refreshed.push({ parsed });
    return { code: "ambiguous", candidates: [
      { repo: "o/r", branch: "main", folder: "factory" },
      { repo: "o/r", branch: "factory/main", folder: "" },
    ] };
  };
  const { v, cx } = mount();
  const shown = draw(v, cx);
  await click(shown.root, "fr-check", cx);
  await until(() => refreshed.length === 1 && !v.firstRunBusy, "the check settles");
  const after = draw(v, cx);
  assert.ok(after.rec.texts.some((t) => /more than one branch and folder/.test(t)));
  assert.ok(findNode(after.root, "fr-choose-0"), "the first exact reading is offered");
  assert.ok(findNode(after.root, "fr-choose-1"), "the second exact reading is offered");
  assert.equal(host.state[CONFIG_KEY], undefined);
  assert.equal(opened.length, 0);
});

test("first-run prompt: cancel writes nothing and does not reappear in a loop on that screen", async () => {
  const { v, cx } = mount();
  const shown = draw(v, cx);
  await click(shown.root, "fr-cancel", cx);
  assert.equal(host.state[AGENTS_KEY], undefined);
  assert.equal(host.state[CONFIG_KEY], undefined);
  for (let i = 0; i < 3; i++) assert.equal(findNode(draw(v, cx).root, "first-run-factory"), undefined, `render ${i + 1} after cancel`);
});

test("first-run prompt: cancel during a check suppresses its save and dry run", async () => {
  let finish;
  S.refresh = async (parsed) => {
    refreshed.push({ parsed });
    if (parsed.repo !== "o/r") return { state: "unavailable", error: "offline", message: "offline" };
    return new Promise((resolve) => { finish = () => resolve({ state: "fresh", count: { agents: 13, squads: 5 }, fetchedAt: 10, commit: COMMIT, resolved: parsed, files: {} }); });
  };
  const { v, cx } = mount();
  v.firstRunInput?.set_value("https://github.com/o/r/tree/main/factory");
  const shown = draw(v, cx);
  await click(shown.root, "fr-check", cx);
  assert.equal(refreshed.length, 1);
  await click(shown.root, "fr-cancel", cx);
  finish();
  await until(() => !v.firstRunBusy, "the check settles");
  assert.equal(host.state[CONFIG_KEY], undefined);
  assert.equal(opened.length, 0);
});

test("first-run prompt: editing the URL during a check invalidates the old answer, as in Settings", async () => {
  let finish;
  S.refresh = async (parsed) => {
    refreshed.push({ parsed });
    if (parsed.repo !== "o/r") return { state: "unavailable", error: "offline", message: "offline" };
    return new Promise((resolve) => { finish = () => resolve({ state: "fresh", count: { agents: 13, squads: 5 }, fetchedAt: 10, commit: COMMIT, resolved: parsed, files: {} }); });
  };
  const { v, cx } = mount();
  v.firstRunInput?.set_value("https://github.com/o/r/tree/main/factory");
  const shown = draw(v, cx);
  await click(shown.root, "fr-check", cx);
  v.firstRunInput?.set_value("not a factory URL");
  v.firstRunInput?.handlers?.change?.({}, cx);
  finish();
  await until(() => !v.firstRunBusy, "the check settles");
  assert.equal(host.state[CONFIG_KEY], undefined);
  assert.equal(opened.length, 0);
});
