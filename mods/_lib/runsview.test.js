// S9 (T-MXI218ZUUBJ): the Runs view model. Pure: the cache view (runscache.js) goes in, strip cards, table rows, chips and the ended list come out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRunsCache } from "./runscache.js";
import { buildRunsView, STRIP_MAX, ENDED_SHOWN } from "./runsview.js";
import { runBadge } from "./runs.js";

const NOW = 50_000_000, MIN = 60000;
const P = [{ id: "P-1", name: "Alpha" }, { id: "P-2", name: "Beta" }];
const term = (address, o = {}) => ({ address, name: `n-${address}`, role: "leader", agent: "claude", started: NOW - 30 * MIN, ...o });
// status: "blocked" | "working" | "stopped" (alive, idle) | "ended" (terminal gone). col: the card's column.
function world(specs, { projects = P, extraTerms = [] } = {}) {
  const runs = [], tasks = [], agents = [], terminals = [];
  for (const s of specs) {
    const t = `t-${s.id}`;
    const ts = s.noLeader ? [term(t, { role: "worker" })] : [term(t), ...(s.members ?? []).map((m) => term(m.address, { role: "worker", name: m.name }))];
    runs.push({ id: s.id, task: s.deleted ? "T-GONE" : `T-${s.id}`, project: s.project ?? "P-1", started: NOW - (s.age ?? 10) * MIN, ...(s.ended ? { ended: NOW - MIN } : {}), ...(s.machine ? { machine: s.machine } : {}), ...(s.title ? { title: s.title } : {}), terminals: ts, ...(s.worktree ? { worktree: s.worktree } : {}) });
    if (!s.deleted) tasks.push({ id: `T-${s.id}`, title: s.title ?? `Card ${s.id}`, column: s.col ?? "doing", project: s.project ?? "P-1" });
    if (s.status !== "ended") for (const x of ts) { terminals.push({ address: x.address }); const st = x.address === t ? s.status : (s.memberStatus?.[x.address] ?? "idle"); agents.push({ address: x.address, status: st }); }
  }
  const cache = createRunsCache({ read: () => ({ runs, tasks, projects, agents, terminals: [...terminals, ...extraTerms] }), now: () => NOW });
  cache.refresh();
  return cache.get();
}
const ids = (xs) => xs.map((x) => x.r.id);
const R = (id, status, o = {}) => ({ id, status, ...o });

test("no runs: empty view, empty hint 'none', no chips, no strip, no ended", () => {
  const v = buildRunsView(world([]), {});
  assert.deepEqual([v.strip, v.rows, v.chips, v.more], [[], [], [], 0]);
  assert.equal(v.empty, "none");
  assert.deepEqual([v.ended.count, v.ended.shown.length], [0, 0]);
});

test("only ended runs: hint 'no-active', the ended count is kept, the list stays hidden until opened", () => {
  const w = world([R("E1", "ended", { ended: true })]);
  const v = buildRunsView(w, {});
  assert.equal(v.empty, "no-active");
  assert.equal(v.ended.count, 1);
  assert.equal(v.ended.open, false);
  assert.deepEqual(v.ended.shown, []);
});

test("order: Needs you, Stopped, Working, then waiting (no slot); newest first inside a group", () => {
  const w = world([R("w-old", "working", { age: 50 }), R("w-new", "working", { age: 5 }), R("wait", "working", { col: "review" }), R("stop", "stopped", { age: 20 }), R("blk", "blocked", { age: 40 }), R("blk2", "blocked", { age: 7 })]);
  const v = buildRunsView(w, {});
  assert.deepEqual(ids(v.strip), ["blk2", "blk", "stop"], "attention goes to the strip: blocked first, stopped next");
  assert.deepEqual(ids(v.rows), ["w-new", "w-old", "wait"], "table: working newest first, waiting last");
});

test("a run in Review or Blocked keeps 'Needs you' and 'Stopped: check the result' (owner decision 1); a working one reads 'waiting (no slot)'", () => {
  const w = world([R("b", "blocked", { col: "review" }), R("s", "stopped", { col: "blocked" }), R("k", "working", { col: "review" })]);
  const v = buildRunsView(w, {});
  const by = Object.fromEntries([...v.strip, ...v.rows].map((x) => [x.r.id, x.badge]));
  assert.deepEqual(by, { b: "Needs you", s: "Stopped: check the result", k: "waiting (no slot)" });
  assert.equal(runBadge(true, "Working"), "waiting (no slot)");
});

test("attention-first: every blocked or stopped run is in the strip, no working run is, and none is in both lists", () => {
  const w = world([R("1", "working"), R("2", "blocked"), R("3", "stopped"), R("4", "working", { col: "review" })]);
  const v = buildRunsView(w, {});
  assert.deepEqual(ids(v.strip).sort(), ["2", "3"]);
  assert.deepEqual(ids(v.rows).sort(), ["1", "4"]);
});

test("strip cap: STRIP_MAX cards, '+N more' counts the rest, the rest lead the table (attention-first holds); stripAll shows every card", () => {
  const specs = Array.from({ length: STRIP_MAX + 3 }, (_, i) => R(`b${i}`, "blocked", { age: i + 1 })).concat([R("w", "working")]);
  const w = world(specs);
  const v = buildRunsView(w, {});
  assert.equal(v.strip.length, STRIP_MAX);
  assert.equal(v.more, 3);
  assert.deepEqual(ids(v.rows).slice(0, 3), [`b${STRIP_MAX}`, `b${STRIP_MAX + 1}`, `b${STRIP_MAX + 2}`]);
  assert.equal(v.rows.at(-1).r.id, "w");
  assert.equal(v.rows.length + v.strip.length, specs.length, "no run is lost");
  const all = buildRunsView(w, { stripAll: true });
  assert.equal(all.strip.length, STRIP_MAX + 3);
  assert.equal(all.more, 0);
  assert.deepEqual(ids(all.rows), ["w"]);
});

test("exactly STRIP_MAX attention runs: no '+N more'", () => {
  const v = buildRunsView(world(Array.from({ length: STRIP_MAX }, (_, i) => R(`b${i}`, "blocked"))), {});
  assert.deepEqual([v.strip.length, v.more, v.rows.length], [STRIP_MAX, 0, 0]);
});

test("card focus (owner decision 3): the blocked member, else the leader, else the first live member; a gone member is never the target", () => {
  const m = [{ address: "tm1", name: "Wrangler" }, { address: "tm2", name: "Inspector" }];
  const blk = buildRunsView(world([R("a", "stopped", { members: m, memberStatus: { tm2: "blocked" } })]), {}).strip[0];
  assert.equal(blk.r.id, "a");
  const stopped = buildRunsView(world([R("a", "stopped", { members: m })]), {}).strip[0];
  assert.equal(stopped.focus.role, "leader");
  assert.equal(stopped.focus.address, "t-a");
  const noLead = buildRunsView(world([R("a", "stopped", { noLeader: true })]), {}).strip[0];
  assert.equal(noLead.focus.address, "t-a", "no leader: the first focusable member");
  assert.equal(noLead.flags.noLeader, true);
});

test("a blocked non-leader member is the focus target of a blocked run", () => {
  const m = [{ address: "tm1", name: "Wrangler" }];
  const v = buildRunsView(world([R("a", "working", { members: m, memberStatus: { tm1: "blocked" } })]), {});
  assert.equal(v.strip[0].focus.address, "tm1");
});

test("flags: deleted task, no leader, remote machine (optional run.machine)", () => {
  const w = world([R("d", "working", { deleted: true }), R("n", "working", { noLeader: true }), R("m", "working", { machine: "mbp-studio" }), R("ok", "working")]);
  const by = Object.fromEntries(buildRunsView(w, {}).rows.map((x) => [x.r.id, x.flags]));
  assert.deepEqual(by.d, { deleted: true, noLeader: false, machine: null });
  assert.deepEqual(by.n, { deleted: false, noLeader: true, machine: null });
  assert.deepEqual(by.m, { deleted: false, noLeader: false, machine: "mbp-studio" });
  assert.deepEqual(by.ok, { deleted: false, noLeader: false, machine: null });
});

test("a run with a worktree exposes the path as copy text, never as row text; no worktree: null", () => {
  const w = world([R("a", "working", { worktree: { path: "/wt/a", branch: "feat/a" } }), R("b", "working")]);
  const by = Object.fromEntries(buildRunsView(w, {}).rows.map((x) => [x.r.id, x]));
  assert.equal(by.a.copyPath, "/wt/a");
  assert.equal(by.b.copyPath, null);
  assert.ok(!JSON.stringify(by.a.summary).includes("/wt/a"), "the path is not part of the visible summary");
});

test("member dots: one per non-coordinator member, in row order; summary counts by status", () => {
  const m = [{ address: "tm1", name: "W" }, { address: "tm2", name: "I" }];
  const e = buildRunsView(world([R("a", "working", { members: m, memberStatus: { tm1: "working", tm2: "idle" } })]), {}).rows[0];
  assert.equal(e.dots.length, 3);
  assert.match(e.summary, /working/);
});

test("slot chips: one per project with a run, active/limit/waiting from the cache (waiting runs do not count)", () => {
  const w = world([R("1", "working", { project: "P-1" }), R("2", "working", { project: "P-1", col: "review" }), R("3", "blocked", { project: "P-2" })]);
  const chips = buildRunsView(w, {}).chips;
  assert.deepEqual(chips.map((c) => [c.name, c.active, c.limit, c.waiting]), [["Alpha", 1, 2, 1], ["Beta", 1, 2, 0]]);
  assert.equal(chips[0].text, "Alpha: Slots 1/2 · 1 waiting");
});

test("141 ended runs: collapsed by default (count only); open shows at most ENDED_SHOWN; the query narrows by id, title, task", () => {
  const ended = Array.from({ length: 141 }, (_, i) => R(`E${i}`, "ended", { ended: true, title: `Old job ${i}`, age: 100 + i }));
  const w = world([R("live", "working"), ...ended]);
  assert.equal(w.endedCount, 141);
  const closed = buildRunsView(w, {});
  assert.deepEqual([closed.ended.count, closed.ended.open, closed.ended.shown.length], [141, false, 0]);
  assert.deepEqual(ids(closed.rows), ["live"]);
  const open = buildRunsView(w, { showEnded: true });
  assert.equal(open.ended.shown.length, ENDED_SHOWN);
  assert.equal(open.ended.matches, 141);
  assert.deepEqual(ids(open.rows), ["live"], "ended runs never enter the active table");
  const q = buildRunsView(w, { showEnded: true, query: "old job 14" });
  assert.deepEqual(ids(q.ended.shown).sort(), ["E14", "E140"]);
  assert.equal(q.ended.matches, 2);
  assert.equal(buildRunsView(w, { showEnded: true, query: "T-E7" }).ended.shown.some((x) => x.r.id === "E7"), true, "task id matches");
  assert.equal(buildRunsView(w, { showEnded: true, query: "E7" }).ended.shown.some((x) => x.r.id === "E7"), true, "run id matches");
  assert.deepEqual(buildRunsView(w, { showEnded: true, query: "zzz" }).ended.shown, []);
});

test("a closed ended list ignores the query; ended order is newest first", () => {
  const w = world([R("E1", "ended", { ended: true, age: 300 }), R("E2", "ended", { ended: true, age: 100 })]);
  assert.deepEqual(ids(buildRunsView(w, { showEnded: true }).ended.shown), ["E2", "E1"]);
  assert.deepEqual(buildRunsView(w, { query: "E1" }).ended.shown, []);
});

test("grouping: a run keeps its project name for the Project column", () => {
  const v = buildRunsView(world([R("1", "working", { project: "P-2" })]), {});
  assert.equal(v.rows[0].projectName, "Beta");
});
