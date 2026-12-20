// FP4 Runs page (T-MXTPTG5M3YS): header text, Show modes, strip cards, table rows with the artboard's columns, empty states. Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRunsCache } from "./runscache.js";
import { buildRunsPage, runsHeader, nextShow, SHOW_MODES, showLabel, fmtDur, clockText, startedText, EMPTY_TEXT } from "./runspage.js";

const MIN = 60000, HOUR = 60 * MIN;
const NOW = new Date(2026, 11, 19, 17, 0, 0).getTime(); // local 17:00
const MID = new Date(2026, 11, 19, 0, 0, 0).getTime();
const term = (address, o = {}) => ({ address, name: `n-${address}`, role: "leader", agent: "claude", started: NOW - 30 * MIN, ...o });
// spec: { id, status: working|blocked|stopped|ended, started, ended, title, squad, col, line }
function world(specs) {
  const runs = [], tasks = [], agents = [], terminals = [];
  for (const s of specs) {
    const t = `t-${s.id}`;
    runs.push({ id: s.id, task: `T-${s.id}`, project: "P-1", started: s.started ?? NOW - 10 * MIN, ...(s.ended ? { ended: s.ended } : {}), name: s.squad ?? "engineering", runner: { kind: "squad", id: "eng" }, space: `sp-${s.id}`, terminals: [term(t, { name: s.leader ?? "CTO" })] });
    tasks.push({ id: `T-${s.id}`, title: s.title ?? `Card ${s.id}`, column: s.col ?? "doing", project: "P-1" });
    if (s.status !== "ended") { terminals.push({ address: t }); agents.push({ address: t, status: s.status === "stopped" ? "idle" : s.status }); }
  }
  const cache = createRunsCache({ read: () => ({ runs, tasks, projects: [{ id: "P-1", name: "Alpha" }], agents, terminals }), now: () => NOW });
  cache.refresh();
  return cache.get();
}
const page = (specs, o = {}) => buildRunsPage(world(specs), { show: "today", query: "", stripAll: false, now: NOW, ...o });
const ids = (xs) => xs.map((x) => x.id);

test("header: 'N active · M need you'; active counts live runs, need you counts blocked and stopped", () => {
  const p = page([{ id: "a", status: "working" }, { id: "b", status: "blocked" }, { id: "c", status: "blocked" }, { id: "e", status: "ended", ended: NOW - HOUR }]);
  assert.equal(p.header, "3 active · 2 need you");
  assert.equal(runsHeader(0, 0), "0 active · 0 need you");
  assert.equal(runsHeader(1, 1), "1 active · 1 need you");
});

test("strip: 'Needs you · N' count, a card per attention run with id · task, title, squad · leader, and only Open room", () => {
  const p = page([{ id: "R-1", status: "blocked", title: "Research asks", squad: "scouting", leader: "Scout" }, { id: "w", status: "working" }]);
  assert.equal(p.strip.count, 1);
  assert.deepEqual(p.strip.cards[0], { id: "R-1", head: "R-1 · T-R-1", title: "Research asks", sub: "scouting · Scout", space: "sp-R-1" });
  assert.deepEqual(p.strip.cards.map((c) => Object.keys(c).sort()), [["head", "id", "space", "sub", "title"]], "no Stop, Task or Copy path on a card");
});

test("strip cap keeps '+N more'; the table still lists every active run once", () => {
  const specs = Array.from({ length: 9 }, (_, i) => ({ id: `b${i}`, status: "blocked", started: NOW - (i + 1) * MIN }));
  const p = page(specs);
  assert.deepEqual([p.strip.cards.length, p.strip.more, p.strip.count], [6, 3, 9]);
  assert.equal(page(specs, { stripAll: true }).strip.cards.length, 9);
  assert.equal(p.rows.length, 9);
});

test("rows: Run, Task, Squad, State (working / asks / stopped / ended), Line, Started 'HH:MM · duration'", () => {
  const p = page([
    { id: "w", status: "working", title: "Design mockups", squad: "design", started: NOW - 12 * MIN },
    { id: "b", status: "blocked", started: NOW - (2 * HOUR + 54 * MIN) },
    { id: "s", status: "stopped" },
    { id: "e", status: "ended", started: NOW - 3 * HOUR, ended: NOW - 90 * MIN, title: "Merged thing" },
  ]);
  const by = Object.fromEntries(p.rows.map((r) => [r.id, r]));
  assert.deepEqual([by.w.task, by.w.squad, by.w.state, by.w.tone, by.w.started], ["Design mockups", "design", "working", "working", "16:48 · 12m"]);
  assert.deepEqual([by.b.state, by.b.tone, by.b.started], ["asks", "asks", "14:06 · 2h 54m"]);
  assert.deepEqual([by.s.state, by.s.tone], ["stopped", "stopped"]);
  assert.deepEqual([by.e.state, by.e.tone, by.e.started], ["ended", "ended", "14:00 · 1h 30m"]); // an ended run's duration stops at its end
});

test("a run parked on a Review or Blocked card without needing you reads 'waiting'", () => {
  const [r] = page([{ id: "k", status: "working", col: "review" }]).rows;
  assert.deepEqual([r.state, r.tone], ["waiting", "waiting"]);
});

test("Show modes: today = active + ended since local midnight; active = no ended; all = every ended run", () => {
  const specs = [{ id: "a", status: "working" }, { id: "e1", status: "ended", started: MID + HOUR, ended: MID + 2 * HOUR }, { id: "e0", status: "ended", started: MID - 5 * HOUR, ended: MID - HOUR }];
  assert.deepEqual(ids(page(specs, { show: "today" }).rows).sort(), ["a", "e1"]);
  assert.deepEqual(ids(page(specs, { show: "active" }).rows), ["a"]);
  assert.deepEqual(ids(page(specs, { show: "all" }).rows).sort(), ["a", "e0", "e1"]);
  assert.deepEqual(SHOW_MODES, ["today", "active", "all"]);
  assert.deepEqual(SHOW_MODES.map(nextShow), ["active", "all", "today"]);
  assert.equal(nextShow("nonsense"), "today");
  assert.deepEqual(SHOW_MODES.map(showLabel), ["active + ended today", "active only", "active + all ended"]);
});

test("rows order: active first (needs you, then working, then waiting), ended after, newest end first", () => {
  const p = page([
    { id: "e-old", status: "ended", started: MID + HOUR, ended: MID + 2 * HOUR }, { id: "e-new", status: "ended", started: MID + 3 * HOUR, ended: MID + 4 * HOUR },
    { id: "w", status: "working" }, { id: "b", status: "blocked" }, { id: "k", status: "working", col: "review" },
  ]);
  assert.deepEqual(ids(p.rows), ["b", "w", "k", "e-new", "e-old"]);
});

test("search narrows the ended rows only (id, title, squad); active runs always stay", () => {
  const specs = [{ id: "live", status: "working", title: "alpha job" }, { id: "E1", status: "ended", title: "Merged #162", ended: MID + HOUR, started: MID }, { id: "E2", status: "ended", title: "Other", ended: MID + HOUR, started: MID }];
  assert.deepEqual(ids(page(specs, { query: "merged" }).rows).sort(), ["E1", "live"]);
  assert.deepEqual(ids(page(specs, { query: "zzz" }).rows), ["live"]);
  assert.deepEqual(ids(page(specs, { query: "e2" }).rows).sort(), ["E2", "live"]);
});

test("the 'all' mode cuts ended rows at 30 newest; the count says how many more", () => {
  const specs = Array.from({ length: 35 }, (_, i) => ({ id: `E${i}`, status: "ended", started: MID - 9 * HOUR - i * MIN, ended: MID - 8 * HOUR - i * MIN }));
  const p = page(specs, { show: "all" });
  assert.equal(p.rows.length, 30);
  assert.equal(p.endedMore, 5);
});

test("empty states: no runs at all, and runs that are all hidden by Show", () => {
  assert.equal(page([]).empty, "none");
  const old = [{ id: "e0", status: "ended", started: MID - 5 * HOUR, ended: MID - HOUR }];
  assert.equal(page(old, { show: "today" }).empty, "no-rows");
  assert.equal(page(old, { show: "all" }).empty, null);
  assert.equal(page([{ id: "a", status: "working" }]).empty, null);
  assert.match(EMPTY_TEXT.none, /No runs yet/);
  assert.match(EMPTY_TEXT["no-rows"], /Show/);
});

test("fmtDur / clockText / startedText", () => {
  assert.deepEqual([0, 30000, 12 * MIN, HOUR, HOUR + 5 * MIN, 25 * HOUR].map(fmtDur), ["<1m", "<1m", "12m", "1h", "1h 5m", "1d 1h"]);
  assert.equal(clockText(new Date(2026, 0, 2, 9, 5).getTime()), "09:05");
  assert.equal(startedText(NOW - 12 * MIN, null, NOW), "16:48 · 12m");
  assert.equal(startedText(undefined, null, NOW), "—");
});

test("the chip: label in the artboard's words, widen mark only while a narrower mode is on", () => {
  assert.equal(page([]).chip, "Show: active + ended today ×");
  assert.equal(page([], { show: "all" }).chip, "Show: active + all ended");
});
