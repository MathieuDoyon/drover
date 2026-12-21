// F5 (T-MXTQGZ4E3W4): the state machine behind Settings > Squads & factory. Pure: the parser and the refresh are injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUrl } from "./factory.js";
import { createFactorySettings, DEFAULT_URL, LABELS } from "./factory-settings.js";

const defer = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const fresh = (a = 22, s = 6) => ({ state: "fresh", count: { agents: a, squads: s }, fetchedAt: 1000, commit: "c" });
function make({ saved = "", refresh } = {}) {
  const calls = [];
  const fs = createFactorySettings({ parseUrl, saved, refresh: async (p, o) => { calls.push({ p, o }); return refresh(p, o); } });
  return { fs, calls };
}

test("default url is a parsable GitHub tree link to the factory folder on main", () => {
  const p = parseUrl(DEFAULT_URL);
  assert.equal(p.ok, true);
  assert.equal(p.host, "github.com");
  assert.deepEqual([p.branch, p.folder], ["main", "factory"]); // read as main + factory first; the remote settles whether main/factory is a branch (D9)
});

test("first run: no saved url shows the prompt with the suggestion and fetches nothing", () => {
  const { fs, calls } = make({ refresh: async () => fresh() });
  const v = fs.view();
  assert.equal(v.status, "idle");
  assert.equal(v.firstRun, true);
  assert.equal(v.suggestion, DEFAULT_URL);
  assert.equal(v.url, "");
  assert.equal(calls.length, 0);
  fs.useSuggestion();
  assert.equal(fs.view().url, DEFAULT_URL);
  assert.equal(fs.view().firstRun, true, "still first run until a Check saves it");
  assert.equal(calls.length, 0, "taking the suggestion does not fetch");
});

test("a saved url is not a first run, and parsed fields show host, repo, branch, folder without a check", () => {
  const { fs, calls } = make({ saved: DEFAULT_URL, refresh: async () => fresh() });
  const v = fs.view();
  assert.equal(v.firstRun, false);
  assert.equal(v.suggestion, null);
  const dp = parseUrl(DEFAULT_URL);
  assert.deepEqual(v.fields, { host: "github.com", repo: dp.repo, branch: "main", folder: "/factory" });
  assert.equal(calls.length, 0);
});

test("Check calls only factoryRefresh with force, goes loading then fresh with the counts", async () => {
  const d = defer();
  const { fs, calls } = make({ saved: DEFAULT_URL, refresh: () => d.promise });
  const p = fs.check();
  assert.equal(fs.view().status, "loading");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].p.host, "github.com");
  assert.equal(calls[0].o.force, true);
  d.resolve(fresh());
  await p;
  const v = fs.view();
  assert.equal(v.status, "fresh");
  assert.deepEqual(v.count, { agents: 22, squads: 6 });
  assert.equal(v.checkedAt, 1000);
  assert.equal(v.saveUrl, DEFAULT_URL, "a url that checked is the one to save");
  assert.equal(v.firstRun, false);
});

test("zero found is the empty state, not a success", async () => {
  const { fs } = make({ saved: DEFAULT_URL, refresh: async () => fresh(0, 0) });
  await fs.check();
  assert.equal(fs.view().status, "empty");
  assert.equal(fs.view().saveUrl, null);
});

test("stale keeps the last copy's count and says why", async () => {
  const { fs } = make({ saved: DEFAULT_URL, refresh: async () => ({ ...fresh(3, 1), state: "stale", error: "dns", message: "The factory host could not be reached (offline or DNS)." }) });
  await fs.check();
  const v = fs.view();
  assert.equal(v.status, "stale");
  assert.deepEqual(v.count, { agents: 3, squads: 1 });
  assert.match(v.message, /offline/);
});

test("unavailable shows the safe message; a throw never leaks its text", async () => {
  const a = make({ saved: DEFAULT_URL, refresh: async () => ({ state: "unavailable", error: "auth", message: "github.com asked for a sign-in." }) });
  await a.fs.check();
  assert.equal(a.fs.view().status, "unavailable");
  assert.equal(a.fs.view().message, "github.com asked for a sign-in.");
  const b = make({ saved: DEFAULT_URL, refresh: async () => { throw new Error("https://user:SECRET@github.com/x failed"); } });
  await b.fs.check();
  assert.equal(b.fs.view().status, "unavailable");
  assert.doesNotMatch(JSON.stringify(b.fs.view()), /SECRET/);
});

test("a refused url is the error state, with zero refresh calls and no echo of the input", async () => {
  for (const bad of ["", "http://github.com/a/b", "https://user:pw@github.com/a/b", "https://evil.example/a/b", "file:///etc/passwd", "https://github.com:444/a/b"]) {
    const { fs, calls } = make({ refresh: async () => fresh() });
    fs.setUrl(bad);
    await fs.check();
    assert.equal(fs.view().status, "error", bad);
    assert.equal(calls.length, 0, bad);
    assert.equal(fs.view().fields, null);
    assert.doesNotMatch(fs.view().message, /pw@|evil\.example|passwd/);
    assert.equal(fs.view().saveUrl, null);
  }
});

test("loading, error, empty, stale and unavailable are told apart by label and icon, not color", async () => {
  const seen = new Map();
  const run = async (name, refresh, url = DEFAULT_URL) => { const { fs } = make({ saved: url, refresh }); await fs.check(); const v = fs.view(); seen.set(name, { label: LABELS[v.status].label, icon: LABELS[v.status].icon }); };
  await run("fresh", async () => fresh());
  await run("empty", async () => fresh(0, 0));
  await run("stale", async () => ({ ...fresh(), state: "stale", message: "x" }));
  await run("unavailable", async () => ({ state: "unavailable", error: "dns", message: "x" }));
  await run("error", async () => fresh(), "ftp://x");
  const loading = LABELS.loading; seen.set("loading", { label: loading.label, icon: loading.icon });
  const labels = [...seen.values()].map((s) => s.label), icons = [...seen.values()].map((s) => s.icon);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(new Set(icons).size, icons.length);
});

test("a changed url cannot be replaced by the older response", async () => {
  const d1 = defer();
  const { fs } = make({ saved: DEFAULT_URL, refresh: (p) => (p.repo === parseUrl(DEFAULT_URL).repo ? d1.promise : Promise.resolve(fresh(1, 1))) });
  const p1 = fs.check();
  fs.setUrl("https://github.com/acme/factory/tree/main/packs");
  assert.equal(fs.view().status, "idle", "editing drops the old result and the loading state");
  d1.resolve(fresh(22, 6));
  await p1;
  assert.equal(fs.view().status, "idle");
  assert.equal(fs.view().count, null);
});

test("a late older Check cannot replace a newer Check of the same url", async () => {
  const d1 = defer(), d2 = defer();
  const q = [d1, d2];
  const { fs } = make({ saved: DEFAULT_URL, refresh: () => q.shift().promise });
  const p1 = fs.check();
  const p2 = fs.check();
  d2.resolve(fresh(5, 2));
  await p2;
  d1.resolve(fresh(99, 99));
  await p1;
  assert.deepEqual(fs.view().count, { agents: 5, squads: 2 });
});

test("an ambiguous link asks the person; choosing one refreshes that reading only; nothing is guessed", async () => {
  const cands = [{ repo: "a/b", branch: "x", folder: "y/z" }, { repo: "a/b", branch: "x/y", folder: "z" }];
  const { fs, calls } = make({ saved: "https://github.com/a/b/tree/x/y/z", refresh: async (p) => (p.ambiguous === true ? { ok: false, state: "unavailable", error: "ambiguous", code: "ambiguous", message: "choose", candidates: cands } : fresh(2, 1)) });
  await fs.check();
  let v = fs.view();
  assert.equal(v.status, "ambiguous");
  assert.deepEqual(v.candidates.map((c) => c.branch), ["x", "x/y"]);
  assert.equal(calls.length, 1, "no second guess");
  await fs.choose(1);
  v = fs.view();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].p.branch, "x/y");
  assert.equal(calls[1].p.folder, "z");
  assert.equal(calls[1].p.ambiguous, false);
  assert.equal(v.status, "fresh");
  assert.deepEqual(v.fields, { host: "github.com", repo: "a/b", branch: "x/y", folder: "/z" });
  assert.equal(v.candidates, null);
});

test("choose with a bad index does nothing", async () => {
  const { fs, calls } = make({ saved: DEFAULT_URL, refresh: async () => fresh() });
  await fs.choose(3);
  assert.equal(calls.length, 0);
});

test("the controller exposes no import, launch or write: only check, choose and url edits", () => {
  const { fs } = make({ refresh: async () => fresh() });
  assert.deepEqual(Object.keys(fs).sort(), ["check", "choose", "setUrl", "useSuggestion", "view"]);
});

test("a resolved split from the fetch is what the tiles show after Check (a unique non-first slash branch)", async () => {
  const url = "https://github.com/acme/factory/tree/release/team/factory";
  const { fs } = make({ saved: url, refresh: async () => ({ ...fresh(), resolved: { host: "github.com", repo: "acme/factory", branch: "release/team", folder: "factory" } }) });
  assert.equal(fs.view().fields.branch, "release", "before Check: the provisional reading");
  await fs.check();
  assert.deepEqual(fs.view().fields, { host: "github.com", repo: "acme/factory", branch: "release/team", folder: "/factory" });
  fs.setUrl(`${url}2`);
  assert.equal(fs.view().fields.branch, "release", "editing drops the resolved fields");
});

test("stale beats empty: a cached zero-count factory with a failed refresh is stale, with its reason and time", async () => {
  const { fs } = make({ saved: DEFAULT_URL, refresh: async () => ({ ...fresh(0, 0), state: "stale", error: "dns", message: "The factory host could not be reached (offline or DNS)." }) });
  await fs.check();
  const v = fs.view();
  assert.equal(v.status, "stale");
  assert.deepEqual(v.count, { agents: 0, squads: 0 });
  assert.equal(v.checkedAt, 1000);
  assert.match(v.message, /offline/);
});
