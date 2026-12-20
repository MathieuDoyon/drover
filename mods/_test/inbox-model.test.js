// T-MXTPTGVHH55 (NY1): the pure model of the Needs-you rows: Settle, Snooze, Woke, Mark unread, the sections and their order.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSettled, formatSettled, parseSnoozed, formatSnoozed, stateOf, isSettled, isSnoozeHidden, isWoke,
  sectionsOf, settlePatch, snoozePatch, unsettlePatch, markUnreadPatch, applyPatchToMap, pruneMap, agoOf, SNOOZE_PRESETS, FIRST, MORE,
} from "../_lib/inbox.js";

const HOUR = 3600000;
const item = (o) => ({ key: "t1", kind: "agent", state: "idle", turn: 3, since: 1000, settled: null, snoozed: null, ...o });

test("labels parse and format as settled=<ms>:<turn> and snoozed=<ms>; bad values read as none", () => {
  assert.equal(formatSettled(1700, 4), "1700:4");
  assert.deepEqual(parseSettled("1700:4"), { at: 1700, turn: 4 });
  assert.equal(formatSnoozed(99), "99");
  assert.equal(parseSnoozed("99"), 99);
  for (const bad of [undefined, null, "", "x", "1700", "1700:", ":4", "1700:x", "-1:2", "1:-2", "1.5:2", [], {}]) assert.equal(parseSettled(bad), null, String(bad));
  for (const bad of [undefined, null, "", "x", "-5", "1.5", "0", [], {}]) assert.equal(parseSnoozed(bad), null, String(bad));
});

test("round trip: what a patch writes is what stateOf reads back after a restart (labels)", () => {
  const p = settlePatch(item({ turn: 7 }), 5000);
  assert.deepEqual(p, { settled: "5000:7", snoozed: "" });
  const labels = { "herdr.seen": "7", settled: p.settled, snoozed: p.snoozed };
  assert.deepEqual(stateOf(labels), { settled: { at: 5000, turn: 7 }, snoozed: null });
  const s = snoozePatch(item(), 9000, 5000);
  assert.deepEqual(stateOf({ snoozed: s.snoozed }), { settled: null, snoozed: 9000 });
});

test("a settled item returns on a higher turn, never by time", () => {
  const s = { at: 1000, turn: 4 };
  assert.equal(isSettled(s, item({ turn: 4 })), true);
  assert.equal(isSettled(s, item({ turn: 3 })), true);
  assert.equal(isSettled(s, item({ turn: 5 })), false);
  // a year later, same turn: still settled
  assert.equal(sectionsOf([item({ turn: 4, settled: s })], 1000 + 365 * 24 * HOUR).settled.rows.length, 1);
  assert.equal(sectionsOf([item({ turn: 5, settled: s })], 1001).active.length, 1);
});

test("a working or blocked agent is not settled even at the same turn", () => {
  const s = { at: 1, turn: 4 };
  assert.equal(isSettled(s, item({ turn: 4, state: "working" })), false);
  assert.equal(isSettled(s, item({ turn: 4, state: "blocked" })), false);
});

test("snooze hides only while it has not woken and the agent is not blocked; after the wake time the row is Woke", () => {
  const now = 10 * HOUR;
  assert.equal(isSnoozeHidden(now + HOUR, item(), now), true);
  assert.equal(isSnoozeHidden(now + HOUR, item({ state: "blocked" }), now), false);
  assert.equal(isSnoozeHidden(now - 1, item(), now), false);
  assert.equal(isWoke(now - 1, item(), now), true);
  assert.equal(isWoke(now + HOUR, item(), now), false);
  assert.equal(isWoke(null, item(), now), false);
  const sec = sectionsOf([item({ snoozed: now + HOUR }), item({ key: "t2", snoozed: now - 5 })], now);
  assert.deepEqual(sec.snoozed.map((x) => x.key), ["t1"]);
  assert.deepEqual(sec.active.map((x) => [x.key, x.woke]), [["t2", true]]);
});

test("sections: needs-you first then newest change in Active; Working shelf; Snoozed soonest wake first; Settled newest first", () => {
  const now = 50 * HOUR;
  const items = [
    item({ key: "idle-old", state: "idle", since: 100 }),
    item({ key: "idle-new", state: "done", since: 900 }),
    item({ key: "need-old", state: "blocked", since: 50 }),
    item({ key: "need-new", state: "blocked", since: 800 }),
    item({ key: "need-tie-b", state: "blocked", since: 800 }),
    item({ key: "work-late", state: "working", since: 700 }),
    item({ key: "work-early", state: "working", since: 300 }),
    item({ key: "snz-late", snoozed: now + 5 * HOUR }),
    item({ key: "snz-soon", snoozed: now + HOUR }),
    item({ key: "set-old", turn: 2, settled: { at: 10, turn: 2 } }),
    item({ key: "set-new", turn: 2, settled: { at: 20, turn: 2 } }),
  ];
  const s = sectionsOf(items, now);
  assert.deepEqual(s.active.map((x) => x.key), ["need-new", "need-tie-b", "need-old", "idle-new", "idle-old"]);
  assert.deepEqual(s.working.map((x) => x.key), ["work-early", "work-late"]);
  assert.deepEqual(s.snoozed.map((x) => x.key), ["snz-soon", "snz-late"]);
  assert.deepEqual(s.settled.rows.map((x) => x.key), ["set-new", "set-old"]);
});

test("a card or wake that needs you sorts with the blocked agents and can be snoozed or settled", () => {
  const c = item({ kind: "card", key: "T-1", state: "need", since: 5 });
  const s = sectionsOf([item({ key: "a", state: "idle", since: 99 }), c], 1);
  assert.deepEqual(s.active.map((x) => x.key), ["T-1", "a"]);
  assert.notEqual(settlePatch(c, 1), null);
  assert.notEqual(snoozePatch(c, 9, 1), null);
  assert.equal(sectionsOf([{ ...c, snoozed: 9 }], 1).snoozed.length, 1);
});

test("a blocked snoozed agent stays in Active and keeps its Snooze label", () => {
  const s = sectionsOf([item({ state: "blocked", snoozed: 10 * HOUR })], HOUR);
  assert.equal(s.active.length, 1);
  assert.equal(s.snoozed.length, 0);
});

test("Settled shelf shows the first 10, then 25 more per step", () => {
  assert.equal([FIRST, MORE].join(), "10,25");
  const many = Array.from({ length: 50 }, (_, i) => item({ key: `s${String(i).padStart(2, "0")}`, turn: 1, settled: { at: i, turn: 1 } }));
  let s = sectionsOf(many, 1000);
  assert.equal(s.settled.rows.length, 10);
  assert.equal(s.settled.total, 50);
  assert.equal(s.settled.more, 25);
  assert.equal(s.settled.rows[0].key, "s49");
  s = sectionsOf(many, 1000, { settledSteps: 1 });
  assert.equal(s.settled.rows.length, 35);
  assert.equal(s.settled.more, 15);
  s = sectionsOf(many, 1000, { settledSteps: 2 });
  assert.equal(s.settled.rows.length, 50);
  assert.equal(s.settled.more, 0);
});

test("settle: refused while the item works or is blocked; clears a snooze", () => {
  assert.equal(settlePatch(item({ state: "working" }), 1), null);
  assert.equal(settlePatch(item({ state: "blocked" }), 1), null);
  assert.deepEqual(settlePatch(item({ turn: 2, snoozed: 99999 }), 5), { settled: "5:2", snoozed: "" });
});

test("snooze: refused for a past time, a blocked agent; presets are In 1 h, In 3 h, This evening, Tomorrow 09:00, Next week and skip the past", () => {
  assert.equal(snoozePatch(item(), 5, 5), null);
  assert.equal(snoozePatch(item(), 4, 5), null);
  assert.equal(snoozePatch(item({ state: "blocked" }), 99, 5), null);
  assert.deepEqual(snoozePatch(item(), 99, 5), { snoozed: "99" });
  const at = (h) => new Date(2026, 11, 18, h, 0, 0).getTime(); // Friday 2026-12-18
  const names = (now) => SNOOZE_PRESETS(now).map((p) => p.label);
  assert.deepEqual(names(at(10)), ["In 1 h", "In 3 h", "This evening", "Tomorrow 09:00", "Next week"]);
  assert.deepEqual(names(at(19)), ["In 1 h", "In 3 h", "Tomorrow 09:00", "Next week"]); // 18:00 is past
  const p = Object.fromEntries(SNOOZE_PRESETS(at(10)).map((x) => [x.label, x.at]));
  assert.equal(p["In 1 h"], at(11));
  assert.equal(p["In 3 h"], at(13));
  assert.equal(p["This evening"], at(18));
  assert.equal(p["Tomorrow 09:00"], new Date(2026, 11, 19, 9, 0, 0).getTime());
  assert.equal(p["Next week"], new Date(2026, 11, 21, 9, 0, 0).getTime()); // Monday
  for (const x of SNOOZE_PRESETS(at(10))) assert.ok(x.at > at(10));
});

test("mark unread rolls herdr.seen back one turn and clears settled and snoozed; only an idle or done agent with turn > 0", () => {
  assert.deepEqual(markUnreadPatch(item({ turn: 5, settled: { at: 1, turn: 5 }, snoozed: 9 })), { seen: "4", settled: "", snoozed: "" });
  assert.deepEqual(markUnreadPatch(item({ turn: 1, state: "done" })), { seen: "0", settled: "", snoozed: "" });
  assert.equal(markUnreadPatch(item({ turn: 0 })), null);
  assert.equal(markUnreadPatch(item({ state: "working" })), null);
  assert.equal(markUnreadPatch(item({ state: "blocked" })), null);
  assert.equal(markUnreadPatch(item({ kind: "card" })), null);
});

test("unsettle clears both labels", () => {
  assert.deepEqual(unsettlePatch(), { settled: "", snoozed: "" });
});

test("cards, asks and wakes: the same patches live in a shared map and survive a read back; an emptied entry is dropped; junk reads as empty", () => {
  let m = applyPatchToMap({}, "T-1", settlePatch(item({ kind: "card", key: "T-1", turn: 8 }), 5));
  assert.deepEqual(m, { "T-1": { settled: "5:8" } });
  assert.deepEqual(stateOf(m["T-1"]), { settled: { at: 5, turn: 8 }, snoozed: null });
  m = applyPatchToMap(m, "T-1", snoozePatch(item({ kind: "card" }), 99, 5));
  assert.deepEqual(m["T-1"], { settled: "5:8", snoozed: "99" });
  m = applyPatchToMap(m, "T-1", unsettlePatch());
  assert.deepEqual(m, {});
  for (const bad of [null, undefined, [], "x", 3]) assert.deepEqual(applyPatchToMap(bad, "k", { snoozed: "9" }), { k: { snoozed: "9" } });
  assert.deepEqual(stateOf(null), { settled: null, snoozed: null });
  assert.deepEqual(stateOf({ settled: 5, snoozed: {} }), { settled: null, snoozed: null });
});

test("pruneMap never expires a settlement by age: it stays until new work or Unsettle; only a stale woken snooze or junk goes", () => {
  const now = 400 * 86400000;
  const m = {
    oldSettled: { settled: `${now - 399 * 86400000}:1` },
    oldSettledAndSnooze: { settled: `${now - 300 * 86400000}:2`, snoozed: String(now - 200 * 86400000) },
    oldWoke: { snoozed: String(now - 31 * 86400000) },
    freshWoke: { snoozed: String(now - 86400000) },
    future: { snoozed: String(now + 5) },
    junk: { settled: "x", snoozed: "y" },
  };
  assert.deepEqual(Object.keys(pruneMap(m, now)).sort(), ["freshWoke", "future", "oldSettled", "oldSettledAndSnooze"]);
  const keep = { a: { settled: `1:1` } };
  assert.equal(pruneMap(keep, now), keep, "the same object comes back when nothing drops");
});

test("a patch never carries a key other than settled, snoozed, seen into the map", () => {
  assert.deepEqual(applyPatchToMap({}, "k", { seen: "4", settled: "1:1", snoozed: "", evil: "x" }), { k: { settled: "1:1" } });
});

test("agoOf: now, minutes, hours, days; no time reads empty", () => {
  const now = 10 * 86400000;
  assert.deepEqual([30000, 5 * 60000, 3 * HOUR, 2 * 86400000].map((d) => agoOf(now - d, now)), ["now", "5m", "3h", "2d"]);
  for (const bad of [0, null, undefined, NaN, -1]) assert.equal(agoOf(bad, now), "");
});

test("a card whose live agent is blocked is blocked: it can be neither settled nor snoozed and it is never parked", () => {
  const c = item({ kind: "card", key: "T-1", state: "blocked", turn: 3 });
  assert.equal(settlePatch(c, 1), null);
  assert.equal(snoozePatch(c, 9, 1), null);
  assert.equal(sectionsOf([{ ...c, snoozed: 99 }], 1).active.length, 1);
  assert.equal(sectionsOf([{ ...c, settled: { at: 1, turn: 3 } }], 1).active.length, 1);
});
