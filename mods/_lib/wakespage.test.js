// FP4 Wakeups page (T-MXTPTG5M3YS): header text, Show modes, the artboard's columns (Id, Message, Target, Schedule, Next, Last, On). Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWakesPage, wakesHeader, nextText, lastText, scheduleText, targetText, nextShow, SHOW_MODES, showLabel, EMPTY_TEXT } from "./wakespage.js";

const MIN = 60000, HOUR = 60 * MIN;
const NOW = new Date(2026, 11, 19, 17, 0, 0).getTime();
const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
const w = (id, o = {}) => ({ id, name: "", text: `msg ${id}`, target: "T-X", status: "scheduled", enabled: true, due: NOW + 8 * MIN, created: 1, ...o });
const info = () => ({ task: null, address: null, name: null });

test("header: 'N on · M off · next in K min' from the open wakeups only", () => {
  const list = [w("W-1"), w("W-2", { due: NOW + 30 * MIN }), w("W-3", { enabled: false, due: NOW + 1 * MIN }), w("W-4", { status: "sent" })];
  assert.equal(wakesHeader(list, NOW), "2 on · 1 off · next in 8 min");
});
test("header: next is a clock time past an hour, 'tomorrow HH:MM' the day after, and absent with nothing on", () => {
  assert.equal(wakesHeader([w("W-1", { due: NOW + 2 * HOUR })], NOW), "1 on · 0 off · next at 19:00");
  assert.equal(wakesHeader([w("W-1", { due: at(20, 9, 0) })], NOW), "1 on · 0 off · next tomorrow 09:00");
  assert.equal(wakesHeader([w("W-1", { enabled: false })], NOW), "0 on · 1 off");
  assert.equal(wakesHeader([], NOW), "0 on · 0 off");
  assert.equal(wakesHeader([w("W-1", { due: NOW - MIN })], NOW), "1 on · 0 off · next now");
});

test("Next: in N min under an hour, HH:MM today, 'tomorrow HH:MM', a date later, 'paused' when off, '—' once ended, 'sending' while sending", () => {
  assert.equal(nextText(w("a"), NOW), "in 8 min");
  assert.equal(nextText(w("a", { due: NOW + 3 * HOUR }), NOW), "20:00");
  assert.equal(nextText(w("a", { due: at(20, 9, 0) }), NOW), "tomorrow 09:00");
  assert.equal(nextText(w("a", { due: at(25, 9, 0) }), NOW), "2026-12-25 09:00");
  assert.equal(nextText(w("a", { enabled: false }), NOW), "paused");
  assert.equal(nextText(w("a", { status: "sent" }), NOW), "—");
  assert.equal(nextText(w("a", { status: "sending" }), NOW), "sending");
  assert.equal(nextText(w("a", { due: NOW - 5 * MIN }), NOW), "now");
});

test("Last: ok after a delivery, expired / failed / cancelled as they are, a dash before any", () => {
  assert.equal(lastText(w("a")), "—");
  assert.equal(lastText(w("a", { count: 2 })), "ok");
  assert.deepEqual([lastText(w("a", { status: "sent" })), lastText(w("a", { status: "expired" })), lastText(w("a", { status: "failed" })), lastText(w("a", { status: "cancelled" }))], ["ok", "expired", "failed", "cancelled"]);
});

test("Schedule: once, every <interval>, or the weekly schedule", () => {
  assert.equal(scheduleText(w("a")), "once");
  assert.equal(scheduleText(w("a", { every: 86400000 })), "every 1d");
  assert.equal(scheduleText(w("a", { every: 30 * MIN })), "every 30m");
  assert.equal(scheduleText(w("a", { sched: { time: "09:00", days: [1, 2, 3, 4, 5] } })), "Weekdays at 09:00");
});

test("Target: the task id, else 'name (address)', else the address", () => {
  assert.equal(targetText(w("a", { target: "T-ABC" }), { task: { id: "T-ABC" }, address: null, name: null }), "T-ABC");
  assert.equal(targetText(w("a", { target: "t3np" }), { task: null, address: "t3np", name: "Drover" }), "Drover (t3np)");
  assert.equal(targetText(w("a", { target: "t9" }), { task: null, address: "t9", name: null }), "t9");
  assert.equal(targetText(w("a", { target: "t9" }), { task: null, address: null, name: null }), "t9");
});

test("rows: id, message (name, else the first line of the text), target, schedule, next, last, on; open wakeups by due time", () => {
  const list = [w("W-2", { due: NOW + 30 * MIN, name: "Daily audit", every: 86400000, count: 1 }), w("W-1", { text: "Check the research\nsecond line" }), w("W-3", { enabled: false, due: NOW + HOUR })];
  const p = buildWakesPage(list, { show: "open", now: NOW, infoOf: info });
  assert.deepEqual(p.rows.map((r) => r.id), ["W-1", "W-2", "W-3"]);
  assert.deepEqual([p.rows[0].message, p.rows[0].next, p.rows[0].last, p.rows[0].on], ["Check the research", "in 8 min", "—", true]);
  assert.deepEqual([p.rows[1].message, p.rows[1].schedule, p.rows[1].last], ["Daily audit", "every 1d", "ok"]);
  assert.deepEqual([p.rows[2].next, p.rows[2].on], ["paused", false]);
});

test("Show modes: on + off = open wakeups, ended = the rest, all = everything; labels in the artboard's words", () => {
  const list = [w("W-1"), w("W-2", { enabled: false }), w("W-3", { status: "sent", at: 5 }), w("W-4", { status: "expired", at: 9 })];
  const ids = (m) => buildWakesPage(list, { show: m, now: NOW, infoOf: info }).rows.map((r) => r.id);
  assert.deepEqual(ids("open"), ["W-1", "W-2"]);
  assert.deepEqual(ids("ended"), ["W-4", "W-3"], "ended: newest first");
  assert.equal(ids("all").length, 4);
  assert.deepEqual(SHOW_MODES, ["open", "ended", "all"]);
  assert.deepEqual(SHOW_MODES.map(nextShow), ["ended", "all", "open"]);
  assert.deepEqual(SHOW_MODES.map(showLabel), ["on + off", "ended", "all"]);
  assert.equal(buildWakesPage(list, { show: "open", now: NOW, infoOf: info }).chip, "Show: on + off ×");
  assert.equal(buildWakesPage(list, { show: "all", now: NOW, infoOf: info }).chip, "Show: all");
});

test("only a scheduled wakeup can be switched; an ended one shows Off and cannot toggle", () => {
  const p = buildWakesPage([w("W-1"), w("W-2", { status: "expired", enabled: false })], { show: "all", now: NOW, infoOf: info });
  assert.deepEqual(p.rows.map((r) => [r.id, r.on, r.canToggle]), [["W-1", true, true], ["W-2", false, false]]);
});

test("empty states: nothing at all, and nothing in this Show mode", () => {
  assert.equal(buildWakesPage([], { show: "open", now: NOW, infoOf: info }).empty, "none");
  assert.equal(buildWakesPage([w("W-1", { status: "sent" })], { show: "open", now: NOW, infoOf: info }).empty, "no-rows");
  assert.equal(buildWakesPage([w("W-1")], { show: "open", now: NOW, infoOf: info }).empty, null);
  assert.match(EMPTY_TEXT.none, /New wakeup/);
  assert.match(EMPTY_TEXT["no-rows"], /Show/);
});
