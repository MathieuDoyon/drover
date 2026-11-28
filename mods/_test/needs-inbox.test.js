// T-MWXS8V0B2HJ: the Needs-you page reads the CLI inbox. With Tasks, Board and Wakeups hidden it was the only view on screen and nothing drained
// data/drover-inbox, so `drover config max-parallel` said "no Drover mod is open". The consumer path runs for real over a temp inbox.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);
const Needs = (await import(new URL("../drover-needs/main.js", import.meta.url).href)).default;
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const IO = await import(new URL("../_lib/io.js", import.meta.url).href); // the reader Tasks, Board and Wakeups share

const MAXP = "drover-runs.max_parallel";
const CLI = join(dirname(fileURLToPath(import.meta.url)), "../drover-tasks/bin/drover");
let home, inbox, host, watches, parked;
const roots = [];
afterEach(() => { parked = []; for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });
beforeEach(() => {
  C.resetCache();
  watches = 0; parked = [];
  home = mkdtempSync(join(tmpdir(), "needs-inbox-"));
  roots.push(home);
  inbox = join(home, "data/drover-inbox");
  mkdirSync(inbox, { recursive: true });
  host = globalThis.__host = {
    appHome: home, home: join(home, "h"), props: {}, notified: [], agents: [], terminals: [], spaces: [], panes: [], layout: null,
    state: { "drover.tasks": [], "drover.projects": [], "drover.runs": [], "drover.wakeups": [] },
    // A folder watch parks until the test fires a folder event, like the real one; `watches` counts the parks on the inbox (other watches never fire).
    watchFolder: (path) => { if (!String(path).endsWith("drover-inbox")) return new Promise(() => {}); watches++; return new Promise((r) => parked.push(r)); },
    hc: async () => ({ code: 0, stdout: "", stderr: "" }),
    exec: (cmd, args) => new Promise((resolve) => execFile(cmd, args, { encoding: "utf8" }, (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr }))),
  };
});

const mkcx = () => { const cx = { notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after() {} }, spawn: (fn) => Promise.resolve().then(() => fn(cx)).catch(() => {}) }; return cx; };
const mountNeeds = () => new Needs().init({}, mkcx());
const mountTasks = () => IO.watchInbox(mkcx());
const fire = () => parked.splice(0).forEach((r) => r()); // a folder event: every parked reader wakes
const drop = (name, cmd) => writeFileSync(join(inbox, `${name}.json`), JSON.stringify(cmd));
const answer = (name) => until(() => existsSync(join(inbox, `${name}.result`)) && readFileSync(join(inbox, `${name}.result`), "utf8"), `the inbox answered ${name}`);

test("a. Needs alone: a probe in the inbox is answered", async () => {
  mountNeeds();
  await until(() => watches >= 1, "Needs finished its first drain and parks on the folder");
  drop("p1", { op: "protocol", ttlMs: 60000 });
  fire();
  assert.match(await answer("p1"), /^ok: protocol \d+$/);
});

test("a2. Needs alone: the real `drover config max-parallel` answers (requests that arrive after startup)", async () => {
  mountNeeds();
  await until(() => watches >= 1, "Needs finished its first drain and parks on the folder");
  // The folder event the real watch would give: whenever a request file sits in the inbox, wake the parked readers.
  const watcher = setInterval(() => { if (readdirSync(inbox).some((n) => n.endsWith(".json"))) fire(); }, 5);
  try {
    const r = await new Promise((resolve) => execFile("bash", [CLI, "config", "max-parallel"], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home, DROVER_CONFIG_WAIT: "10", HC_TERMINAL_ID: "t42" } }, (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })));
    assert.equal(r.code, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /^ok: drover-runs\.max_parallel 2 /);
  } finally { clearInterval(watcher); }
});

test("b. Needs and Tasks over the same inbox: one config-set is applied once", async () => {
  mountNeeds();
  mountTasks();
  await until(() => watches >= 2, "both readers finished their first drain and park");
  drop("c1", { op: "config-set", key: MAXP, value: 4, from: "t9", ttlMs: 60000 });
  fire();
  await until(() => watches >= 4, "both readers read the folder after the request and parked again");
  assert.equal(await answer("c1"), `ok: ${MAXP} 2 -> 4`);
  assert.equal(host.notified.filter((n) => n.title === "Parallel runs changed").length, 1, "one announcement: applied once");
  assert.deepEqual(host.state["drover.config"], { "drover-runs": { max_parallel: 4 } });
});
