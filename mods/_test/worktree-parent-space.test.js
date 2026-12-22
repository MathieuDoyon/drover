// T-MXZ0CPXDRNT: a --worktree run is a tab of its parent/project space. The herdr-app simulator
// keeps the space/tab graph consistent enough that a second launch can prove it lands in the space
// the first launch created.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { tempdir } from "./tempdirs.js";
import { until, drain } from "./stubs/until.js";
import fs from "node:fs/promises";

register("./hooks.js", import.meta.url);

const APP = { id: "P-1", name: "App", repos: [{ path: "/r/app", base: "main" }] };
const CFG = {
  agents: [{ id: "lead", name: "Lead", command: "claude --model sonnet", instructions: "" }],
  squads: [{ id: "sq", name: "Squad", leader: "lead", members: [] }],
};
const TASK = (id, project = "P-1") => ({ id, title: `Card ${id}`, desc: "", column: "todo", priority: "P2", tags: [], project, created: 1, updated: 1 });

let tmp;
beforeEach(async () => {
  tmp = tempdir("worktree-space-");
  let n = 0;
  const calls = [];
  const host = globalThis.__host = {
    appHome: "/app",
    home: tmp,
    state: {
      "drover.agents": CFG,
      "drover.projects": [APP],
      "drover.runs": [],
      "drover.tasks": [TASK("T-1"), TASK("T-2")],
    },
    calls,
    terms: {},
    panes: [],
    spaces: [],
    focused: null,
    layouts: [],
    async exec(cmd, args) {
      if (cmd === "git") {
        if (args[0] === "rev-parse") return { code: 0, stdout: `${APP.repos[0].path}\n`, stderr: "" };
        if (args[0] === "worktree" && args[1] === "add") return { code: 0, stdout: "", stderr: "" };
        return { code: 1, stdout: "", stderr: "unexpected git" };
      }
      if (cmd !== "herdr-app") return { code: 0, stdout: "", stderr: "" };
      const [, op, ...rest] = args;
      calls.push([op, rest]);
      if (op !== "tab.new" && op !== "space.new") return { code: 0, stdout: "{}", stderr: "" };
      const terminal = `t${++n}`;
      const val = (flag) => rest.includes(flag) ? rest[rest.indexOf(flag) + 1] : undefined;
      const folder = val("--folder");
      let space = op === "tab.new" ? val("--space") : `sp-new-${n}`;
      let sp = host.spaces.find((s) => s.id === space);
      if (!sp) {
        sp = { id: space, name: val("--name") ?? space, folder, tabs: [] };
        host.spaces.push(sp);
      }
      const tab = { id: `tab-${n}` };
      sp.tabs.push(tab);
      host.panes.push({ terminal, tab: tab.id, cwd: folder });
      return { code: 0, stdout: JSON.stringify({ terminal, space }), stderr: "" };
    },
    async herdr(op, ...args) { return this.exec("herdr-app", ["do", op, ...args]); },
    run(fn) { return Promise.resolve().then(() => fn({ notify() {} })); },
    notify() {},
  };
});

afterEach(async () => fs.rm(tmp, { recursive: true, force: true }));

const io = await import("../_lib/io.js");
const R = await import("../_lib/runs.js");
const arg = (args, flag) => args[args.indexOf(flag) + 1];
const firstOpen = () => globalThis.__host.calls.find(([op]) => op === "tab.new" || op === "space.new");
const opens = () => globalThis.__host.calls.filter(([op]) => op === "tab.new" || op === "space.new");
const wtOf = (id) => R.worktreeOf(tmp, APP.repos[0].path, { id, title: `Card ${id}` }).path;
const launch = async (id = "T-1", opts = {}) => {
  const r = await io.launch({ id, title: `Card ${id}`, project: "P-1" }, { kind: "squad", id: "sq" }, { worktree: true, ...opts });
  assert.equal(r.error, undefined);
  return r;
};

test("launch --worktree attaches to the reporting coordinator's space before any other project match", async () => {
  const host = globalThis.__host;
  host.spaces = [
    { id: "sp-boss", name: "Boss space", tabs: [{ id: "boss-tab" }] },
    { id: "sp-name", name: "App", tabs: [] },
  ];
  host.panes = [{ terminal: "tBoss", tab: "boss-tab", cwd: "/unrelated" }];
  await launch("T-1", { reportTo: "tBoss" });
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-boss");
  assert.equal(arg(args, "--folder"), wtOf("T-1"));
  assert.equal(opens().some(([op]) => op === "space.new"), false);
});

test("launch --worktree finds the live project coordinator's space", async () => {
  const host = globalThis.__host;
  host.spaces = [{ id: "sp-live", name: "Coordinator space", tabs: [{ id: "live-tab" }] }];
  host.panes = [{ terminal: "tBoss", tab: "live-tab", cwd: "/somewhere" }];
  host.terminals = [{ address: "tBoss" }];
  host.state["drover.runs"] = [{ id: "R-D", project: "P-1", started: 1, terminals: [{ address: "tBoss", agent: "drover", coordinator: true }] }];
  host.focused = { space: "sp-focused", cwd: "/x" };
  await launch();
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-live");
  assert.equal(arg(args, "--folder"), wtOf("T-1"));
});

test("launch --worktree finds a project space by exact project-name match", async () => {
  const host = globalThis.__host;
  host.spaces = [{ id: "sp-app", name: "App", tabs: [] }];
  host.focused = { space: "sp-focused", cwd: "/x" };
  await launch();
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-app");
});

test("launch --worktree finds a project space by the space folder or a pane inside the project repo", async () => {
  for (const [space, panes] of [
    [{ id: "sp-repo", name: "unrelated", folder: "/r/app", tabs: [] }, []],
    [{ id: "sp-panes", name: "unrelated", tabs: [{ id: "tab-x" }] }, [{ terminal: "tx", tab: "tab-x", cwd: "/r/app/src" }]],
  ]) {
    const host = globalThis.__host;
    host.calls.length = 0;
    host.spaces = [space];
    host.panes = panes;
    host.state["drover.runs"] = [];
    const r = await io.launch({ id: "T-1", title: "Card T-1", project: "P-1" }, { kind: "squad", id: "sq" }, { worktree: true });
    assert.equal(r.error, undefined);
    const [op, args] = firstOpen();
    assert.equal(op, "tab.new");
    assert.equal(arg(args, "--space"), space.id);
  }
});

test("launch --worktree falls back to the focused space when no project space is known", async () => {
  const host = globalThis.__host;
  host.spaces = [{ id: "sp-focused", name: "Focused", tabs: [] }];
  host.focused = { space: "sp-focused", cwd: "/elsewhere" };
  await launch();
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-focused");
});

test("with no parent space, launch --worktree creates one project-named space and later worktree runs join it", async () => {
  const host = globalThis.__host;
  host.spaces = [];
  host.focused = null;
  await launch("T-1");
  const [op1, args1] = firstOpen();
  assert.equal(op1, "space.new");
  assert.equal(arg(args1, "--name"), "App");
  assert.equal(arg(args1, "--folder"), wtOf("T-1"));
  const created = arg(args1, "--name") && host.spaces[0]?.id;
  assert.ok(created, "the simulator recorded the created project space");

  host.calls.length = 0;
  await launch("T-2");
  const [op2, args2] = firstOpen();
  assert.equal(op2, "tab.new");
  assert.equal(arg(args2, "--space"), created);
  assert.equal(arg(args2, "--folder"), wtOf("T-2"));
  assert.equal(opens().some(([op]) => op === "space.new"), false);
});

test("two overlapping first launches of one project make ONE project space, and both runs land in it", async () => {
  const host = globalThis.__host;
  host.spaces = [];
  host.focused = null;
  // Every space.new is held. Both launches run while the first creation is still in flight: every host op here
  // settles in microtasks, so the drain gives the second launch every chance to reach its own decision.
  const gates = [];
  const realExec = host.exec;
  host.exec = function (cmd, args, ...rest) {
    if (cmd === "herdr-app" && args[1] === "space.new") return new Promise((res) => gates.push(res)).then(() => realExec.call(this, cmd, args, ...rest));
    return realExec.call(this, cmd, args, ...rest);
  };
  const one = launch("T-1");
  await until(() => gates.length >= 1, "the first launch reached space.new");
  const two = launch("T-2");
  await drain(60); // the second launch decides while the first creation is still held
  for (const res of gates.splice(0)) res();
  const [r1, r2] = await Promise.all([one, two]);
  host.exec = realExec;
  assert.equal(r1.error, undefined);
  assert.equal(r2.error, undefined);
  const made = opens().filter(([op]) => op === "space.new");
  assert.equal(made.length, 1, `exactly one project space is made, got ${made.length}`);
  assert.equal(r1.space, r2.space, "both runs share the one project space");
});

test("a fresh foreign spacebind reservation makes the launch wait and join the space the other instance is making", async () => {
  const host = globalThis.__host;
  host.spaces = [];
  host.focused = null;
  host.state["drover.spacebind"] = { "P-1": Date.now() };
  const realExec = host.exec;
  let hooked = false;
  host.exec = function (cmd, args, ...rest) {
    if (cmd === "sleep" && !hooked) {
      hooked = true; // the other instance finishes while this launch waits: the space appears, the reservation clears
      host.spaces.push({ id: "sp-made", name: "App", tabs: [] });
      delete host.state["drover.spacebind"]["P-1"];
    }
    return realExec.call(this, cmd, args, ...rest);
  };
  const r = await launch("T-1");
  host.exec = realExec;
  assert.equal(r.error, undefined);
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-made");
  assert.equal(opens().some(([o]) => o === "space.new"), false, "never a duplicate project space");
});

test("a stale spacebind reservation does not block creation of the project space", async () => {
  const host = globalThis.__host;
  host.spaces = [];
  host.focused = null;
  host.state["drover.spacebind"] = { "P-1": Date.now() - 130000 };
  const r = await launch("T-1");
  assert.equal(r.error, undefined);
  const [op, args] = firstOpen();
  assert.equal(op, "space.new");
  assert.equal(arg(args, "--name"), "App");
});

test("an exact project space beats a newer non-worktree run's incidental recorded space", async () => {
  const host = globalThis.__host;
  host.spaces = [
    { id: "sp-scratch", name: "Scratch", tabs: [] },
    { id: "sp-app", name: "App", folder: "/r/app", tabs: [] },
  ];
  host.state["drover.runs"] = [{ id: "R-PLAIN", project: "P-1", space: "sp-scratch", started: 5, worktree: null, terminals: [] }];
  await launch("T-1");
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-app");
});

test("a worktree run records sharedSpace, and a renamed parent space is still found by the next launch", async () => {
  const host = globalThis.__host;
  host.spaces = [];
  host.focused = null;
  const r1 = await launch("T-1");
  assert.equal(r1.sharedSpace, true, "the run records that its space is a shared parent, never exclusive");
  const made = host.spaces[0];
  assert.ok(made, "the first launch created the project space");
  made.name = "Renamed parent"; // the person renames it: no name match, no repo evidence (worktree tabs live outside the repo)
  host.calls.length = 0;
  const r2 = await launch("T-2");
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), made.id);
  assert.equal(r2.space, made.id);
  assert.equal(opens().some(([o]) => o === "space.new"), false);
});

test("an explicit marked parent outranks an ordinary checkout space in the project repo", async () => {
  const host = globalThis.__host;
  host.spaces = [
    { id: "sp-renamed-parent", name: "Renamed parent", tabs: [] },
    { id: "sp-main-checkout", name: "unrelated", folder: "/r/app", tabs: [] },
  ];
  host.state["drover.runs"] = [{ id: "R-WT", project: "P-1", space: "sp-renamed-parent", started: 5, worktree: { path: "/wt/old" }, sharedSpace: true, terminals: [] }];
  await launch("T-1");
  const [op, args] = firstOpen();
  assert.equal(op, "tab.new");
  assert.equal(arg(args, "--space"), "sp-renamed-parent");
});
