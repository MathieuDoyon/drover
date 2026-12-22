import { test } from "node:test";
import assert from "node:assert/strict";
import { addProject } from "./store.js";
import { withRemote } from "./remote.js";
import { startGuard, BIND_KEY } from "./runs.js";
import { projectDroverState, parentSpace } from "./projectdrover.js";

const { projects } = addProject(addProject([], { name: "A", repos: "/a" }, 1).projects, { name: "B", repos: "/b" }, 2);
const [A, B] = projects;
const drv = (address, project, extra = {}) => ({ id: "D" + address, task: null, project, started: 1, terminals: [{ address, agent: "drover" }], ...extra });
const st = (project, runs, alive = [], live = new Map(), launching = false) => projectDroverState({ project, runs, alive: new Set(alive), live, launching });

test("no run: Open Drover, no dot", () => {
  const s = st(A, []);
  assert.deepEqual([s.state, s.label, s.dot, s.address, s.disabled], ["none", "Open Drover", "none", null, false]);
});
test("stale ended run whose terminal is gone: Open Drover, not Go", () => {
  const s = st(A, [drv("t1", A.id, { ended: 5 })], ["t9"]);
  assert.deepEqual([s.state, s.label, s.dot], ["none", "Open Drover", "none"]);
});
test("live Drover: Go to Drover with that exact terminal; working = live dot, idle = idle dot", () => {
  const runs = [drv("t1", A.id), drv("t2", B.id)];
  const busy = st(A, runs, ["t1", "t2"], new Map([["t1", "working"]]));
  assert.deepEqual([busy.state, busy.label, busy.address, busy.dot], ["live", "Go to Drover", "t1", "live"]);
  const idle = st(A, runs, ["t1", "t2"], new Map([["t1", "idle"]]));
  assert.deepEqual([idle.address, idle.dot], ["t1", "idle"]);
  assert.equal(st(B, runs, ["t1", "t2"]).address, "t2"); // the right project, never another's terminal
});
test("dead or offline terminal (not alive): Open Drover", () => {
  assert.equal(st(A, [drv("t1", A.id)], []).state, "none");
});
test("a Drover of another project does not make this one Go", () => {
  assert.equal(st(A, [drv("t2", B.id)], ["t2"]).state, "none");
});
test("remote project: refused, naming the machine", () => {
  const r = withRemote([A], A.id, { machine: "box", projectId: "P-REMOTE1" })[0];
  const s = st(r, []);
  assert.equal(s.state, "remote"); assert.equal(s.disabled, true); assert.match(s.reason, /box/);
});
test("no repo path: refused with an actionable reason", () => {
  const s = st({ ...A, repos: [] }, []);
  assert.equal(s.state, "norepo"); assert.equal(s.disabled, true); assert.match(s.reason, /repo path/);
});
test("removed project: refused", () => {
  const s = st(undefined, []);
  assert.equal(s.state, "missing"); assert.equal(s.disabled, true);
});
test("repeated click: while opening, the button reads Opening… and is disabled", () => {
  const s = st(A, [], [], new Map(), true);
  assert.deepEqual([s.state, s.label, s.disabled, s.dot], ["opening", "Opening…", true, "none"]);
});
test("a live Drover wins over a launch in flight (Go, never Opening…)", () => {
  assert.equal(st(A, [drv("t1", A.id)], ["t1"], new Map(), true).state, "live");
});
test("concurrent windows: the second Drover is refused by the guard, for a live Drover and for a bind in flight", () => {
  const c = (extra) => ({ tasks: [], runs: [], projects, binding: {}, alive: new Set(), live: new Map(), ...extra });
  const live = startGuard(c({ runs: [drv("t1", A.id)], alive: new Set(["t1"]) }), { runner: "drover", project: A.id });
  assert.match(live.error, /already has Drover t1/);
  const binding = startGuard(c({ binding: { [A.id]: Date.now() } }), { runner: "drover", project: A.id });
  assert.match(binding.error, /already being bound/);
  assert.equal(BIND_KEY, "drover.binding");
  assert.equal(startGuard(c({ runs: [drv("t1", A.id)], alive: new Set(["t1"]) }), { runner: "drover", project: B.id }).ok, true);
});

test("custom coordinator: labels use its name and live terminals of its agent id resolve", () => {
  const coordinator = { id: "boss", name: "Boss", explicit: true };
  const bossRun = { id: "RB", task: null, project: A.id, started: 1, terminals: [{ address: "tb", agent: "boss", name: "Boss", coordinator: true }] };
  const none = projectDroverState({ project: A, runs: [], alive: new Set(), live: new Map(), launching: false, coordinator });
  assert.deepEqual([none.state, none.label, none.disabled], ["none", "Open Boss", false]);
  const live = projectDroverState({ project: A, runs: [bossRun], alive: new Set(["tb"]), live: new Map(), launching: false, coordinator });
  assert.deepEqual([live.state, live.label, live.address], ["live", "Go to Boss", "tb"]);
});

test("no configured coordinator: disabled with a clear reason before any launch", () => {
  const coordinator = { id: null, name: "coordinator", reason: "No Main coordinator agent is configured. Mark one in Agents." };
  const s = projectDroverState({ project: A, runs: [], alive: new Set(), live: new Map(), launching: false, coordinator });
  assert.equal(s.state, "nocoordinator");
  assert.equal(s.disabled, true);
  assert.match(s.reason, /No Main coordinator/);
  assert.match(s.label, /^Open /);
});

test("after designation switches: Go uses the live terminal's recorded name, Open uses the current resolver", () => {
  const oldRun = { id: "R-old", project: A.id, started: 1, terminals: [{ address: "td", agent: "drover", name: "Drover", coordinator: true }] };
  const boss = { id: "boss", name: "Boss", explicit: true };
  const live = projectDroverState({ project: A, runs: [oldRun], alive: new Set(["td"]), live: new Map(), coordinator: boss });
  assert.equal(live.label, "Go to Drover");
  const none = projectDroverState({ project: A, runs: [], alive: new Set(), live: new Map(), coordinator: boss });
  assert.equal(none.label, "Open Boss");
});

// ---- T-MXZ0CPXDRNT review 1: parentSpace evidence and machine filtering ----

const PS = (o) => parentSpace({ project: { id: "P-1", name: "App", repos: [{ path: "/r/app", base: "main" }] }, ...o });

test("parentSpace: a same-project worktree run's still-existing recorded parent space is evidence even after the space was renamed away", () => {
  const wt = { worktree: { path: "/wt/card" }, sharedSpace: true };
  const runs = [{ id: "R-1", project: "P-1", space: "sp-renamed", started: 1, terminals: [], ...wt }];
  const spaces = [{ id: "sp-renamed", name: "Renamed parent", folder: "/wt/card", tabs: [] }];
  assert.equal(PS({ runs, spaces }), "sp-renamed");
  // the newest qualifying run with a still-existing recorded space wins
  const older = { id: "R-0", project: "P-1", space: "sp-old", started: 0, terminals: [], ...wt };
  const both = [...spaces, { id: "sp-old", name: "Old", tabs: [] }];
  assert.equal(PS({ runs: [older, ...runs], spaces: both }), "sp-renamed");
  // a recorded space that is gone, or of another project, is no evidence
  assert.equal(PS({ runs, spaces: [] }), null);
  assert.equal(PS({ runs: [{ ...runs[0], project: "P-OTHER" }], spaces }), null);
});

test("parentSpace: incidental recorded placement is never parent evidence", () => {
  const scratch = { id: "sp-scratch", name: "Scratch", tabs: [] };
  // a non-worktree run opened wherever focus put it: its recorded space says nothing about the project
  const plain = [{ id: "R-1", project: "P-1", space: "sp-scratch", started: 2, worktree: null, terminals: [] }];
  assert.equal(PS({ runs: plain, spaces: [scratch] }), null);
  // a pre-feature worktree run's per-task space (no sharedSpace marker) is exclusive placement, not a parent
  const legacy = [{ id: "R-2", project: "P-1", space: "sp-scratch", started: 2, worktree: { path: "/wt/old" }, terminals: [] }];
  assert.equal(PS({ runs: legacy, spaces: [scratch] }), null);
});

test("parentSpace: recorded inference never overrides the exact project name, but beats incidental repo evidence", () => {
  const wt = { worktree: { path: "/wt/card" }, sharedSpace: true };
  const runs = [{ id: "R-1", project: "P-1", space: "sp-renamed", started: 1, terminals: [], ...wt }];
  const spaces = [
    { id: "sp-renamed", name: "Renamed parent", tabs: [] },
    { id: "sp-app", name: "App", tabs: [] },
  ];
  assert.equal(PS({ runs, spaces }), "sp-app", "the exact project-name space outranks even qualifying recorded evidence");
  // but it still beats incidental repo evidence and the focused fallback
  const repoSpace = [
    { id: "sp-renamed", name: "Renamed parent", tabs: [] },
    { id: "sp-main-checkout", name: "unrelated", folder: "/r/app", tabs: [] },
  ];
  assert.equal(PS({ runs, spaces: repoSpace }), "sp-renamed", "the explicit marked parent outranks an ordinary checkout space in the project repo");
  assert.equal(PS({ runs, spaces: [spaces[0]], focused: { space: "sp-f" } }), "sp-renamed");
});

test("parentSpace: a project name longer than the 40-character space cap still matches the space the first launch made", () => {
  const long = "A project whose name is definitely longer than forty characters";
  const project = { id: "P-1", name: long, repos: [{ path: "/r/app" }] };
  const spaces = [{ id: "sp-cut", name: long.slice(0, 40), tabs: [] }];
  assert.equal(parentSpace({ project, spaces }), "sp-cut");
  // an exact full-length name still matches, and an unrelated 40-prefix lookalike of another case does not
  assert.equal(parentSpace({ project, spaces: [{ id: "sp-full", name: long, tabs: [] }] }), "sp-full");
  assert.equal(parentSpace({ project, spaces: [{ id: "sp-other", name: "other", tabs: [] }] }), null);
});

test("parentSpace: spaces on another machine are never a parent for a local worktree", () => {
  // a remote exact-name space loses to local repo evidence, and alone it is no match at all
  const remote = { id: "box/sp-remote", name: "App", machine: "box", tabs: [] };
  const local = { id: "sp-local", name: "unrelated", folder: "/r/app", tabs: [] };
  assert.equal(PS({ spaces: [remote, local] }), "sp-local");
  assert.equal(PS({ spaces: [remote] }), null);
  // a remote recorded space is no evidence either
  const runs = [{ id: "R-1", project: "P-1", space: "box/sp-remote", started: 1, terminals: [] }];
  assert.equal(PS({ runs, spaces: [remote] }), null);
  // a remote focused space is refused; a local one (machine null or absent) is used
  assert.equal(PS({ spaces: [], focused: { space: "box/sp-remote", machine: "box" } }), null);
  assert.equal(PS({ spaces: [], focused: { space: "sp-f", machine: null } }), "sp-f");
  assert.equal(PS({ spaces: [], focused: { space: "sp-f" } }), "sp-f");
  // a focused space that the space list marks remote is refused even when the focus itself says nothing
  assert.equal(PS({ spaces: [{ id: "sp-f", name: "F", machine: "box", tabs: [] }], focused: { space: "sp-f" } }), null);
});
