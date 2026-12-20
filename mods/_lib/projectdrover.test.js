import { test } from "node:test";
import assert from "node:assert/strict";
import { addProject } from "./store.js";
import { withRemote } from "./remote.js";
import { startGuard, BIND_KEY } from "./runs.js";
import { projectDroverState } from "./projectdrover.js";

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
