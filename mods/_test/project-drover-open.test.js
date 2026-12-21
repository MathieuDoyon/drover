// Projects ▶ Open Drover / Go to Drover (#146): openProjectDrover re-checks at the click, focuses the live Drover or starts one in its own project-named space.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const APP = { id: "P-1", name: "App", repos: [{ path: "/r/app", default: true }], folders: [], branch: "main" };
const OTHER = { id: "P-2", name: "Other", repos: [{ path: "/r/other", default: true }], folders: [], branch: "main" };
let host, calls, ran, n;
// Launch tests name their runners explicitly; there is no default herd to lean on.
const HERD = { agents: [
  { id: "drover", name: "Drover", soul: "drover", command: "claude", instructions: "", version: 1 },
  { id: "claude", name: "Claude", command: "claude", instructions: "", version: 1 },
], squads: [] };
const setup = ({ projects = [APP, OTHER], runs = [], terminals = [], failOpen = false, failFocus = false, herd = HERD } = {}) => {
  calls = []; ran = []; n = 0;
  host = globalThis.__host = { appHome: "/app", home: "/home/u", props: {}, notified: [], terminals, spaces: [{ id: "sp-other", name: "Unrelated", tabs: [{ id: "tab-o" }] }],
    focused: { space: "sp-other", cwd: "/somewhere" }, state: { "drover.projects": projects, "drover.runs": runs, "drover.agents": herd }, readTextFile: async () => null };
  host.run = async (cmd, args) => { ran.push([cmd, args]); if (failFocus) throw new Error("no such terminal"); };
  host.exec = async (cmd, args) => {
    if (cmd === "git") return { code: 0, stdout: "/r/app\n" };
    if (cmd !== "herdr-app") return { code: 0, stdout: "" };
    const [, op, ...rest] = args;
    calls.push([op, rest]);
    if (failOpen) return { code: 1, stdout: JSON.stringify({ error: "cannot open" }) };
    return { code: 0, stdout: JSON.stringify({ terminal: `t${++n}`, space: "sp-new" }) };
  };
};
const { openProjectDrover, projectDroverNow } = await import("../_lib/io.js");
const drv = (address, project, extra = {}) => ({ id: "D" + address, task: null, project, started: 1, terminals: [{ address, agent: "drover" }], ...extra });
const opens = () => calls.filter(([op]) => op === "tab.new" || op === "space.new");
const arg = (rest, flag) => rest[rest.indexOf(flag) + 1];

beforeEach(() => setup());

test("no live Drover: opens one in a space named after the project, at its repo, bound to it", async () => {
  const r = await openProjectDrover("P-1");
  assert.equal(r.error, undefined);
  assert.equal(opens().length, 1);
  const [op, rest] = opens()[0];
  assert.equal(op, "space.new");
  assert.equal(arg(rest, "--name"), "App");
  assert.equal(arg(rest, "--folder"), "/r/app");
  assert.equal(host.state["drover.runs"][0].project, "P-1");
  assert.equal(host.state["drover.runs"][0].space, "sp-new");
});
test("an unrelated space is not touched: no tab.new into it, no focus call", async () => {
  await openProjectDrover("P-1");
  assert.equal(calls.some(([op, rest]) => op === "tab.new" && arg(rest, "--space") === "sp-other"), false);
  assert.deepEqual(ran, []);
});
test("live Drover: focuses that exact terminal and starts nothing", async () => {
  setup({ runs: [drv("t5", "P-1"), drv("t6", "P-2")], terminals: [{ address: "t5" }, { address: "t6" }] });
  const r = await openProjectDrover("P-1");
  assert.equal(r.error, undefined);
  assert.deepEqual(ran, [["agent.focus", { terminal: "t5" }]]);
  assert.deepEqual(opens(), []);
});
test("Go twice: two focuses, still no second Drover", async () => {
  setup({ runs: [drv("t5", "P-1")], terminals: [{ address: "t5" }] });
  await openProjectDrover("P-1"); await openProjectDrover("P-1");
  assert.equal(ran.length, 2);
  assert.deepEqual(opens(), []);
});
test("stale ended run with a dead terminal: opens a new Drover", async () => {
  setup({ runs: [drv("t5", "P-1", { ended: 9 })], terminals: [] });
  await openProjectDrover("P-1");
  assert.equal(opens().length, 1);
  assert.deepEqual(ran, []);
});
test("repeated click while opening: one Drover only", async () => {
  const [a, b] = await Promise.all([openProjectDrover("P-1"), openProjectDrover("P-1")]);
  assert.equal(opens().length, 1);
  assert.equal([a, b].filter((x) => x.busy).length, 1);
});
test("the in-flight lock is released after a failed launch: a retry can open", async () => {
  setup({ failOpen: true });
  const r = await openProjectDrover("P-1");
  assert.match(r.error, /cannot open/);
  assert.equal(projectDroverNow(APP).state, "none"); // no false live dot, no stuck Opening…
  host.exec = async (cmd, args) => (cmd === "herdr-app" ? (calls.push([args[1], args.slice(2)]), { code: 0, stdout: JSON.stringify({ terminal: "t9", space: "sp-new" }) }) : { code: 0, stdout: "/r/app\n" });
  assert.equal((await openProjectDrover("P-1")).error, undefined);
});
test("failed launch: an actionable error notice and no run saved", async () => {
  setup({ failOpen: true });
  await openProjectDrover("P-1");
  assert.ok(host.notified.some((x) => x.level === "error" && /cannot open/.test(x.body)));
  assert.deepEqual(host.state["drover.runs"], []);
});
test("remote project: refused, nothing started", async () => {
  setup({ projects: [{ ...APP, remote: { machine: "box", projectId: "P-REM0001", transport: "exec" } }] });
  const r = await openProjectDrover("P-1");
  assert.match(r.error, /box/);
  assert.deepEqual(opens(), []);
  assert.ok(host.notified.some((x) => x.level === "error"));
});
test("project without a repo: refused with the fix, nothing started", async () => {
  setup({ projects: [{ ...APP, repos: [] }] });
  const r = await openProjectDrover("P-1");
  assert.match(r.error, /repo path/);
  assert.deepEqual(opens(), []);
});
test("removed or renamed project: an id that is gone is refused; a rename still resolves by id", async () => {
  assert.match((await openProjectDrover("P-GONE")).error, /no longer exists/);
  setup({ projects: [{ ...APP, name: "Renamed" }] });
  await openProjectDrover("P-1");
  assert.equal(arg(opens()[0][1], "--name"), "Renamed");
});
test("a focus on a dead terminal reports an error instead of a false Go", async () => {
  setup({ runs: [drv("t5", "P-1")], terminals: [{ address: "t5" }], failFocus: true });
  const r = await openProjectDrover("P-1");
  assert.match(r.error, /no such terminal/);
  assert.ok(host.notified.some((x) => x.level === "error"));
});
test("a squad or card launch keeps its old tab placement (only the task-less project Drover gets its own space)", async () => {
  const { launch } = await import("../_lib/io.js");
  setup();
  await launch(null, { kind: "agent", id: "drover" }, {}); // unbound Drover: a tab in the focused space
  assert.equal(opens()[0][0], "tab.new");
});
test("a second window: a bind already in flight there shows Opening… here and opens nothing", async () => {
  setup();
  host.state["drover.binding"] = { "P-1": Date.now() };
  assert.equal(projectDroverNow(APP).state, "opening");
  const r = await openProjectDrover("P-1");
  assert.equal(r.busy, true);
  assert.deepEqual(opens(), []);
});
test("a bind older than its TTL does not block (a crashed window never sticks the button)", async () => {
  setup();
  host.state["drover.binding"] = { "P-1": Date.now() - 200000 };
  assert.equal(projectDroverNow(APP).state, "none");
  assert.equal((await openProjectDrover("P-1")).error, undefined);
});

// Only a genuine project Drover gets its own space: other task-less launches that carry a project keep their tab (the Create cards flow, a helper agent).
const firstOpen = async (runner, o) => { setup(); const { launch } = await import("../_lib/io.js"); await launch(null, runner, { project: "P-1", ...o }); return opens()[0]; };
test("Create cards with a non-drover agent and a project: tab.new, no new space", async () => {
  assert.equal((await firstOpen({ kind: "agent", id: "claude" }, { create: true }))[0], "tab.new");
});
test("Create cards with a drover runner: tab.new, no new space", async () => {
  assert.equal((await firstOpen({ kind: "agent", id: "drover" }, { create: true }))[0], "tab.new");
});
test("a non-drover agent bound to a project: tab.new", async () => {
  assert.equal((await firstOpen({ kind: "agent", id: "claude" }, {}))[0], "tab.new");
});
test("a bound project Drover: space.new named after the project", async () => {
  const [op, rest] = await firstOpen({ kind: "agent", id: "drover" }, {});
  assert.equal(op, "space.new"); assert.equal(arg(rest, "--name"), "App");
});

// T-MXXLAJ9E244: Open starts the resolved coordinator, never the literal id "drover".
const CUSTOM_HERD = { agents: [
  { id: "boss", name: "Boss", command: "claude", instructions: "", version: 1, coordinator: true },
  { id: "claude", name: "Claude", command: "claude", instructions: "", version: 1 },
], squads: [] };
test("custom Main coordinator: project open starts boss exactly once and binds it to the project", async () => {
  setup({ herd: CUSTOM_HERD });
  const r = await openProjectDrover("P-1");
  assert.equal(r.error, undefined);
  assert.equal(opens().length, 1);
  const run = host.state["drover.runs"][0];
  assert.equal(run.project, "P-1");
  assert.deepEqual(run.terminals.map((t) => t.agent), ["boss"]);
  assert.equal(arg(opens()[0][1], "--name"), "App");
});
test("custom Main coordinator: its live terminal is the one Go focuses", async () => {
  const bossRun = { id: "RB", task: null, project: "P-1", started: 1, terminals: [{ address: "tb", agent: "boss", name: "Boss", coordinator: true }] };
  setup({ herd: CUSTOM_HERD, runs: [bossRun], terminals: [{ address: "tb" }] });
  const r = await openProjectDrover("P-1");
  assert.equal(r.error, undefined);
  assert.deepEqual(ran, [["agent.focus", { terminal: "tb" }]]);
  assert.deepEqual(opens(), []);
});
test("no configured coordinator: project open is refused with the reason and starts nothing", async () => {
  setup({ herd: { agents: [{ id: "helper", name: "Helper", command: "claude", instructions: "", version: 1 }], squads: [] } });
  const r = await openProjectDrover("P-1");
  assert.match(r.error, /No Main coordinator/i);
  assert.deepEqual(opens(), []);
});
