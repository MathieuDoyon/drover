// FP4 Projects page (T-MXTPTG5M3YS): the row model, the header text, the Show filter and the queue switch effect (pure).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addProject, setQueue, queueOn } from "./store.js";
import { projectRows, headerText, SHOW_ACTIVE, showRows, queueSwitch, QUEUE_NOTE, shortPath } from "./projectpage.js";

const mk = (name, repo, extra = {}, now = 1) => addProject([], { name, repos: repo, branch: extra.branch ?? "", ...extra }, now).project;
const A = { ...mk("trail-app", "/h/u/Developer/trail-app", { release_squad: "qs" }), id: "P-A" };
const B = { ...mk("Rejump App", "/h/u/Developer/rejump", { branch: "develop" }), id: "P-B", queue: true };
const C = { ...mk("Empty", "/x"), id: "P-C", created: 1 };
const card = (id, project, column = "ready", extra = {}) => ({ id, project, column, title: id, ...extra });
const run = (id, task, project, addr) => ({ id, task, project, started: 1, terminals: [{ address: addr, agent: "claude" }] });
const HOME = "/h/u";

test("projectRows: name, ~ repo, branch, queue flag, release squad name, open cards (no done, no archived), active runs", () => {
  const tasks = [card("T1", "P-A"), card("T2", "P-A", "doing"), card("T3", "P-A", "done"), card("T4", "P-A", "ready", { archived: true }), card("T5", "P-B")];
  const runs = [run("R1", "T2", "P-A", "t1"), run("R2", "T1", "P-A", "t2")];
  const rows = projectRows({ projects: [A, B], tasks, runs, live: new Map([["t1", "working"]]), alive: new Set(["t1"]), squads: [{ id: "qs", name: "quality-and-security" }], home: HOME });
  assert.deepEqual(rows.map((r) => [r.id, r.name, r.repo, r.branch, r.queue, r.squad, r.open, r.active]), [
    ["P-A", "trail-app", "~/Developer/trail-app", "main", false, "quality-and-security", 2, 1], // R2's terminal is gone: not active
    ["P-B", "Rejump App", "~/Developer/rejump", "develop", true, "—", 1, 0],
  ]);
});
test("projectRows: a squad no longer on this machine shows its id; a project with no repo shows a dash", () => {
  const p = { id: "P-Z", name: "Z", repos: [], folders: [], branch: "main", release_squad: "gone" };
  const [r] = projectRows({ projects: [p], tasks: [], runs: [], live: new Map(), alive: new Set(), squads: [], home: HOME });
  assert.deepEqual([r.squad, r.repo], ["gone", "—"]);
});
test("a run parked on a Review or Blocked card is not an active run", () => {
  const tasks = [card("T1", "P-A", "review")];
  const [r] = projectRows({ projects: [A], tasks, runs: [run("R1", "T1", "P-A", "t1")], live: new Map([["t1", "working"]]), alive: new Set(["t1"]), squads: [], home: HOME });
  assert.equal(r.active, 0);
});
test("shortPath: home becomes ~, other paths stay", () => {
  assert.equal(shortPath("/h/u/x", "/h/u"), "~/x");
  assert.equal(shortPath("/h/uow/x", "/h/u"), "/h/uow/x");
  assert.equal(shortPath("/srv/x", ""), "/srv/x");
});

test("headerText: 'N projects · queue on in M', singular for one", () => {
  assert.equal(headerText([A, B, C, C]), "4 projects · queue on in 1");
  assert.equal(headerText([A]), "1 project · queue on in 0");
  assert.equal(headerText([]), "0 projects · queue on in 0");
});
test("headerText follows the switch at once: setQueue on then off moves the count", () => {
  const on = setQueue([A, B, C], "P-A", true).projects;
  assert.equal(headerText(on), "3 projects · queue on in 2");
  assert.equal(headerText(setQueue(on, "P-B", false).projects), "3 projects · queue on in 1");
});

test("Show: active keeps projects with open cards, an active run, queue on, or created in the last day; all keeps every one", () => {
  const now = 10 * 86400000;
  const old = (p) => ({ ...p, created: 1 });
  const rows = projectRows({ projects: [old(A), old(B), old(C), { ...C, id: "P-N", name: "New", created: now - 1000 }], tasks: [card("T1", "P-A")], runs: [], live: new Map(), alive: new Set(), squads: [], home: HOME });
  assert.deepEqual(showRows(rows, SHOW_ACTIVE, now).map((r) => r.id), ["P-A", "P-B", "P-N"]);
  assert.equal(showRows(rows, "all", now).length, 4);
});

test("the footer note is the artboard's sentence", () => {
  assert.equal(QUEUE_NOTE, "Queue is off by default: a Drover picks up nothing until you turn it on for a project.");
});

// ---- the switch: the same effect as `drover queue on|off` (setQueue + the bound Drover's Queue wakeup) ----
const wake = (id, target, text, enabled) => ({ id, target, text, enabled, status: "scheduled" });
const drover = (address, project) => ({ id: "D" + address, task: null, project, started: 1, terminals: [{ address, agent: "drover" }] });

test("queueSwitch on: project flag set, the live Drover's Queue wakeup enabled, other wakeups untouched", () => {
  const wakes = [wake("W-1", "t9", "Queue", false), wake("W-2", "t9", "Check CI", false), wake("W-3", "t8", "Queue", false)];
  const r = queueSwitch({ projects: [A, B], wakes, runs: [drover("t9", "P-A"), drover("t8", "P-B")], alive: new Set(["t9", "t8"]) }, "P-A", true);
  assert.equal(queueOn(r.projects, "P-A"), true);
  assert.deepEqual(r.wakes.map((w) => [w.id, w.enabled]), [["W-1", true], ["W-2", false], ["W-3", false]]);
  assert.deepEqual([r.drover, r.noWake], ["t9", false]);
});
test("queueSwitch off: flag cleared (no key), the Queue wakeup paused", () => {
  const r = queueSwitch({ projects: [B], wakes: [wake("W-1", "t9", "Queue", true)], runs: [drover("t9", "P-B")], alive: new Set(["t9"]) }, "P-B", false);
  assert.equal(queueOn(r.projects, "P-B"), false);
  assert.ok(!("queue" in r.projects[0]));
  assert.equal(r.wakes[0].enabled, false);
});
test("queueSwitch: no live Drover leaves the wakeups alone; on with a Drover that has no Queue wakeup reports noWake", () => {
  const wakes = [wake("W-1", "t9", "Queue", false)];
  const none = queueSwitch({ projects: [A], wakes, runs: [drover("t9", "P-A")], alive: new Set() }, "P-A", true);
  assert.deepEqual([none.wakes, none.drover, none.noWake], [wakes, null, false]);
  const missing = queueSwitch({ projects: [A], wakes: [], runs: [drover("t9", "P-A")], alive: new Set(["t9"]) }, "P-A", true);
  assert.deepEqual([missing.drover, missing.noWake], ["t9", true]);
  const off = queueSwitch({ projects: [A], wakes: [], runs: [drover("t9", "P-A")], alive: new Set(["t9"]) }, "P-A", false);
  assert.equal(off.noWake, false); // off never asks for a wakeup
});
test("queueSwitch: an unknown project is an error and changes nothing", () => {
  const r = queueSwitch({ projects: [A], wakes: [], runs: [], alive: new Set() }, "P-NONE", true);
  assert.match(r.error, /P-NONE/);
  assert.equal(r.projects, undefined);
});
test("queueSwitch: on then off then on is idempotent per step (no duplicate wakeups, no second flag)", () => {
  let s = { projects: [A], wakes: [wake("W-1", "t9", "Queue", false)], runs: [drover("t9", "P-A")], alive: new Set(["t9"]) };
  for (const on of [true, true, false, false, true]) { const r = queueSwitch(s, "P-A", on); s = { ...s, projects: r.projects, wakes: r.wakes }; }
  assert.equal(s.wakes.length, 1);
  assert.deepEqual([queueOn(s.projects, "P-A"), s.wakes[0].enabled], [true, true]);
});
