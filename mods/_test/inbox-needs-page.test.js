import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";
import { drain } from "./stubs/until.js";
import { needsCounts } from "../_lib/needs.js";
import { INBOX_KEY } from "../_lib/inbox.js";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const Needs = (await import(new URL("../drover-needs/main.js", import.meta.url).href)).default;
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const IO = await import(new URL("../_lib/io.js", import.meta.url).href);

const NOW = 1_000_000;
const P = { id: "P-1", name: "Alpha", repos: [], folders: [], branch: "main" };
const PR = { id: "P-R", name: "box1", repos: [], folders: [], branch: "main", remote: { machine: "box1", projectId: "P-9", id: "B-1", writes: true } };
const card = (i, o = {}) => ({ id: `T-${i}`, title: `card ${i}`, column: "doing", priority: "P2", tags: [], created: i, updated: i, project: P.id, archived: false, agent: `t${100 + i}`, run: null, notes: [], desc: "", assignee: null, source: null, ...o });
const wake = (o = {}) => ({ id: "W-1", target: "t9", text: "hi", name: "ping", due: NOW - 10, expires: NOW - 5, status: "failed", reason: "no", at: NOW - 1000, enabled: true, ...o });
const mk = (tasks, o = {}) => needsCounts(tasks, new Map(), new Set(), [], o.wakes ?? [], NOW, new Map(), o.dismissed);

// ---- the page ----
const SHARED = "drover.needs.dismissed";
function setup(tasks, { wakes = [], dismissed, inbox, remote = null, agentsList = [], terminalsList = [], hcCode = 0 } = {}) {
  C.resetCache(); for (const m of ["drover-tasks", "drover-needs"]) C.setSettings(m, {});
  IO.resetRemoteWriter();
  const raw = { "drover.tasks": tasks, "drover.projects": remote ? [P, PR] : [P], "drover.runs": [], "drover.wakeups": wakes, ...(dismissed ? { [SHARED]: dismissed } : {}), ...(inbox ? { [INBOX_KEY]: inbox } : {}) };
  if (remote) raw["drover.remote.box1.P-9"] = { at: Date.now(), tasks: remote, picks: { assignees: [], projects: [] } };
  const runs = [], overlays = [], hcCalls = [], notified = [];
  const host = {
    props: {}, notified, home: "/h", appHome: "/nowhere", state: raw, focused: { terminal: "t1", cwd: "/x", space: null }, spaces: [], panes: [], layout: null,
    exec: async () => ({ code: 1, stdout: "", stderr: "" }), hc: async (argv) => { hcCalls.push(argv); return { code: hcCode, stdout: "", stderr: hcCode ? "boom" : "" }; },
    readTextFile: async () => null, writeTextFile: async () => {}, watchFolder: () => new Promise(() => {}), // blocks like the real one: watchInbox loops on it
    run: (...a) => { runs.push(a); }, openOverlay: (o) => { overlays.push(o); return "ov"; },
    agents: agentsList, terminals: terminalsList,
  };
  globalThis.__host = host;
  const spawned = [], timers = [];
  let stopped = 0;
  const violations = [];
  // The context of init, render and timers, and the long-lived one a cx.spawn callback receives (acx). A click gets a fresh strict one (see fresh()).
  const acx = { notify() {}, spawn(f) { spawned.push(Promise.resolve().then(() => f(acx))); } };
  const cx = { notify() {}, stop_propagation() { stopped++; }, spawn(f) { spawned.push(Promise.resolve().then(() => f(acx))); }, focus_handle: () => ({ focus() {} }), timer: { every(ms, f) { timers.push(f); }, after() {} } };
  // gpui-kit.d.ts: an ordinary Context is valid for one host call only. This fake throws on any use after the handler returned; only spawn hands over a long-lived context.
  const fresh = () => {
    const c = { dead: false };
    const live = (what) => { if (c.dead) { violations.push(what); throw new Error(`stale context: ${what} after the call returned`); } };
    return Object.assign(c, { stop_propagation() { live("stop_propagation"); stopped++; }, notify() { live("notify"); }, spawn(f) { live("spawn"); spawned.push(Promise.resolve().then(() => f(acx))); } });
  };
  const v = new Needs(); v.init({}, cx);
  spawned.length = 0; // init starts the inbox reader (T-MWXS8V0B2HJ), a loop that never ends: settle() must not wait on it
  return { v, cx, raw, runs, overlays, hcCalls, notified, fresh, violations, tick: () => timers.forEach((f) => f(cx)), settle: () => Promise.all(spawned.splice(0)), stopped: () => stopped };
}
const rec = (v, cx) => { globalThis.__rec = { ids: [], texts: [] }; try { const root = v.render(cx); return { root: root[NODE], ...globalThis.__rec }; } finally { globalThis.__rec = undefined; } };
const find = (n, id) => (n.id === id ? n : n.kids.map((k) => find(k, id)).find(Boolean));
const click = (s, id) => {
  const r = s.fresh(); // render gets a strict context too: a handler that keeps it across an await is stale
  let n; try { n = find(rec(s.v, r).root, id); } finally { r.dead = true; }
  assert.ok(n, `no element ${id}`); const c = s.fresh(); try { return n.args.on_click[0]({}, c); } finally { c.dead = true; } };
const has = (s, id) => rec(s.v, s.cx).ids.includes(id);


// ===== T-MXTPTGVHH55 (NY1): Settle, Snooze, Mark unread on the Needs-you rows =====
const hover = (s, id, on = true) => { const n = find(rec(s.v, s.cx).root, id); const c = s.fresh(); try { n.args.on_hover[0](on, c); } finally { c.dead = true; } };
const agent = (n, o = {}) => ({ address: `t${n}`, status: "idle", space_name: "Alpha", title: `agent ${n}`, pane_name: null, app: "claude-code", since: 500 + n, ...o });
const term = (n, o = {}) => ({ address: `t${n}`, turn: 4, labels: {}, ...o });
const IDS = (s) => rec(s.v, s.cx).ids;

test("needsCounts: a settled card leaves attention and counts.needs until its rev rises; time alone never brings it back", () => {
  const t = [card(1, { rev: 3 }), card(2, { rev: 1 })];
  const inbox = { "T-1": { settled: `5:3` } };
  const v = needsCounts(t, new Map(), new Set(), [], [], NOW + 365 * 86400000, new Map(), {}, inbox);
  assert.deepEqual(v.attention.map((a) => a.key), ["T-2"]);
  assert.equal(v.counts.needs, 1);
  assert.equal(v.items.find((i) => i.key === "T-1").settled.turn, 3);
  const w = needsCounts([card(1, { rev: 4 }), card(2, { rev: 1 })], new Map(), new Set(), [], [], NOW, new Map(), {}, inbox);
  assert.deepEqual(w.attention.map((a) => a.key), ["T-1", "T-2"]);
});

test("needsCounts: a snoozed card hides until the wake time, then it is back and Woke", () => {
  const inbox = { "T-1": { snoozed: String(NOW + 1000) } };
  const t = [card(1)];
  assert.equal(needsCounts(t, new Map(), new Set(), [], [], NOW, new Map(), {}, inbox).counts.needs, 0);
  const later = needsCounts(t, new Map(), new Set(), [], [], NOW + 1000, new Map(), {}, inbox);
  assert.equal(later.counts.needs, 1);
});

test("the page: Settle on a card writes settled=<now>:<rev> to the shared map, drops the count, and the row sits on the folded Settled shelf", () => {
  const s = setup([card(1, { rev: 3 }), card(2)]);
  hover(s, "need-T-1");
  click(s, "needact-settle-T-1");
  const e = s.raw[INBOX_KEY]["T-1"];
  assert.match(e.settled, /^\d+:3$/);
  s.tick();
  assert.ok(!IDS(s).includes("need-T-1"), "folded: no row");
  assert.ok(IDS(s).includes("needs-shelf-settled"));
  assert.ok(rec(s.v, s.cx).texts.includes("1"), "the count excludes it");
  click(s, "needs-shelf-settled");
  assert.ok(IDS(s).includes("need-T-1"));
});

test("the page: Snooze on a card offers the presets; a pick writes snoozed=<ms> and moves the row to the Snoozed shelf", () => {
  const s = setup([card(1)]);
  hover(s, "need-T-1");
  click(s, "needact-snooze-T-1");
  const ids = IDS(s).filter((i) => i.startsWith("needact-snooze-at-T-1-"));
  assert.ok(ids.length >= 2, "presets listed");
  click(s, ids[0]);
  assert.ok(Number(s.raw[INBOX_KEY]["T-1"].snoozed) > Date.now());
  s.tick();
  assert.ok(IDS(s).includes("needs-shelf-snoozed"));
  assert.ok(!IDS(s).includes("need-T-1"));
});

test("a settled card returns when the card changes (rev up), not by time", () => {
  const s = setup([card(1, { rev: 3 })], { inbox: { "T-1": { settled: `5:3` } } });
  assert.ok(!IDS(s).includes("need-T-1"));
  s.raw["drover.tasks"] = [card(1, { rev: 4 })];
  s.tick();
  assert.ok(IDS(s).includes("need-T-1"));
});

test("agents: Active shows an idle agent; Settle writes the labels through hc (settled=<now>:<turn>, snoozed cleared)", async () => {
  const s = setup([], { agentsList: [agent(7)], terminalsList: [term(7, { turn: 4 })] });
  s.tick();
  assert.ok(IDS(s).includes("need-agent/t7"));
  hover(s, "need-agent/t7");
  click(s, "needact-settle-agent/t7");
  await s.settle();
  assert.equal(s.hcCalls.length, 1);
  const [cmd, addr, a, b] = s.hcCalls[0];
  assert.deepEqual([cmd, addr, b], ["label", "t7", "snoozed="]);
  assert.match(a, /^settled=\d+:4$/);
});

test("agents: a settled label survives a restart (a fresh view over the same labels) and a higher turn brings the agent back", () => {
  const labels = { settled: "5:4" };
  const s = setup([], { agentsList: [agent(7)], terminalsList: [term(7, { turn: 4, labels })] });
  s.tick();
  assert.ok(!IDS(s).includes("need-agent/t7"));
  assert.ok(IDS(s).includes("needs-shelf-settled"));
  const t = setup([], { agentsList: [agent(7)], terminalsList: [term(7, { turn: 5, labels })] });
  t.tick();
  assert.ok(IDS(t).includes("need-agent/t7"));
});

test("agents: a blocked agent is not settleable or snoozable; a working agent sits on the folded Working shelf", () => {
  const s = setup([], { agentsList: [agent(7, { status: "blocked" }), agent(8, { status: "working" })], terminalsList: [term(7), term(8)] });
  s.tick();
  assert.ok(IDS(s).includes("need-agent/t7"));
  hover(s, "need-agent/t7");
  assert.ok(!IDS(s).includes("needact-settle-agent/t7"));
  assert.ok(!IDS(s).includes("needact-snooze-agent/t7"));
  assert.ok(IDS(s).includes("needs-shelf-working"));
  assert.ok(!IDS(s).includes("need-agent/t8"));
  click(s, "needs-shelf-working");
  assert.ok(IDS(s).includes("need-agent/t8"));
});

test("Mark unread (row menu) rolls herdr.seen back one turn and clears settled and snoozed; only for an idle or done agent", async () => {
  const s = setup([card(1)], { agentsList: [agent(7)], terminalsList: [term(7, { turn: 3, labels: { "herdr.seen": "3" } })] });
  s.tick();
  assert.ok(!IDS(s).includes("needmenu-unread-T-1"));
  click(s, "needact-menu-agent/t7");
  click(s, "needmenu-unread-agent/t7");
  await s.settle();
  assert.deepEqual(s.hcCalls, [["label", "t7", "herdr.seen=2", "settled=", "snoozed="]]);
  click(s, "needact-menu-T-1");
  assert.ok(!IDS(s).includes("needmenu-unread-T-1"), "a card has nothing to mark unread");
});

test("a card claimed by a live agent does not also show that agent as its own row", () => {
  const s = setup([card(1, { agent: "t9" })], { agentsList: [agent(9, { status: "blocked" })], terminalsList: [term(9)] });
  s.tick();
  assert.ok(IDS(s).includes("need-T-1"));
  assert.ok(!IDS(s).includes("need-agent/t9"));
});

test("empty states: nothing at all says 'Nothing needs you'; shelves with no rows are not drawn", () => {
  const s = setup([]);
  assert.ok(rec(s.v, s.cx).texts.includes("Nothing needs you"));
  for (const sh of ["working", "snoozed", "settled"]) assert.ok(!IDS(s).includes(`needs-shelf-${sh}`), sh);
});

test("the Settled shelf shows 10, then Show 25 more", () => {
  const inbox = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`T-${i + 1}`, { settled: `${i + 1}:0` }]));
  const s = setup(Array.from({ length: 40 }, (_, i) => card(i + 1)), { inbox });
  click(s, "needs-shelf-settled");
  assert.equal(IDS(s).filter((i) => /^need-T-/.test(i)).length, 10);
  click(s, "needs-settled-more");
  assert.equal(IDS(s).filter((i) => /^need-T-/.test(i)).length, 35);
});

test("opening a Woke row clears its stale snooze label; Unsettle on a Settled row clears the settle", () => {
  const s = setup([card(1), card(2)], { inbox: { "T-1": { snoozed: String(Date.now() - 5) }, "T-2": { settled: `5:0` } } });
  click(s, "need-T-1");
  assert.equal(s.raw[INBOX_KEY]["T-1"], undefined);
  click(s, "needs-shelf-settled");
  click(s, "needact-unsettle-T-2");
  assert.equal(s.raw[INBOX_KEY]["T-2"], undefined);
});

// ===== Round 1 review (Inspector): blocked card asks, age expiry, header count, artboard rows, keyboard =====
const BLOCKED = { agentsList: [{ address: "t9", status: "blocked" }], terminalsList: [{ address: "t9" }] };

test("needsCounts: a card whose live agent is blocked is a blocked item; a saved snooze or settle never parks it", () => {
  const live = new Map([["t9", { status: "blocked" }]]);
  const t = [card(1, { agent: "t9", rev: 3 })];
  const v = needsCounts(t, live, new Set(["t9"]), [], [], NOW, new Map(), {}, { "T-1": { snoozed: String(NOW + 5000), settled: "5:3" } });
  assert.equal(v.items[0].state, "blocked");
  assert.deepEqual(v.attention.map((a) => a.key), ["T-1"]);
  assert.equal(v.counts.needs, 1);
});

test("page: a blocked card-backed ask offers no Settle, no Snooze and no menu entry for them, even on hover", () => {
  const s = setup([card(1, { agent: "t9" })], BLOCKED);
  s.tick();
  hover(s, "need-T-1");
  for (const id of ["needact-settle-T-1", "needact-snooze-T-1"]) assert.ok(!IDS(s).includes(id), id);
  click(s, "needact-menu-T-1");
  for (const id of ["needmenu-settle-T-1", "needmenu-snooze-T-1"]) assert.ok(!IDS(s).includes(id), id);
});

test("page: a snooze saved while the agent was gone does not hide the card once its agent blocks", () => {
  const inbox = { "T-1": { snoozed: String(Date.now() + 3600000) } };
  const gone = setup([card(1, { agent: "t9" })], { inbox });
  assert.ok(!IDS(gone).includes("need-T-1"), "gone agent: snoozed");
  const blocked = setup([card(1, { agent: "t9" })], { inbox, ...BLOCKED });
  blocked.tick();
  assert.ok(IDS(blocked).includes("need-T-1"), "blocked agent: shown");
  assert.ok(rec(blocked.v, blocked.cx).texts.includes("1"));
});

test("sweep: a settlement older than 30 days stays in the shared map and the card stays settled (no return by time)", () => {
  const old = Date.now() - 45 * 86400000;
  const s = setup([card(1, { rev: 3 })], { inbox: { "T-1": { settled: `${old}:3` }, "T-2": { snoozed: String(Date.now() - 40 * 86400000) } } });
  s.tick();
  assert.deepEqual(s.raw[INBOX_KEY], { "T-1": { settled: `${old}:3` } });
  assert.ok(!IDS(s).includes("need-T-1"));
  assert.ok(IDS(s).includes("needs-shelf-settled"));
});

test("page header counts the Active rows shown, agents included; settled, snoozed and working rows are not counted", () => {
  const only = setup([], { agentsList: [agent(7, { status: "blocked" })], terminalsList: [term(7)] });
  only.tick();
  assert.ok(rec(only.v, only.cx).texts.includes("1"), "agent-only");
  const mixed = setup([card(1), card(2), card(3)], { inbox: { "T-2": { settled: "5:0" } }, agentsList: [agent(7), agent(8, { status: "working" })], terminalsList: [term(7), term(8)] });
  mixed.tick();
  const r = rec(mixed.v, mixed.cx);
  assert.equal(r.ids.filter((i) => /^need-/.test(i)).length, 3, "T-1, T-3 and the idle agent");
  assert.ok(r.texts.includes("3"));
  assert.equal(mixed.v.cache.get().counts.needs, 2, "the switch and the Dock stay card + wake only");
});

const nodeOf = (s, id) => find(rec(s.v, s.cx).root, id);
const textsOf = (n) => { const out = []; const walk = (x) => { for (const k of Object.keys(x.args)) for (const a of x.args[k]) if (typeof a === "string") out.push(a); x.kids.forEach(walk); }; walk(n); return out; };
import { existsSync } from "node:fs";

test("artboard rows: the project or space label line, the state word and its age as separate spans, the age of an idle agent, Working with its elapsed time", () => {
  const since = Date.now() - 5 * 60000;
  const s = setup([card(1)], { agentsList: [agent(7, { since }), agent(8, { status: "working", since }), agent(9, { status: "blocked", since })], terminalsList: [term(7), term(8), term(9)] });
  s.tick();
  click(s, "needs-shelf-working");
  const idle = textsOf(nodeOf(s, "need-agent/t7")), work = textsOf(nodeOf(s, "need-agent/t8")), need = textsOf(nodeOf(s, "need-agent/t9")), c = textsOf(nodeOf(s, "need-T-1"));
  assert.ok(idle.includes("Alpha") && idle.includes("Idle") && idle.includes("5m"), idle.join("|"));
  assert.ok(work.includes("Alpha") && work.includes("Working") && work.includes("5m"), work.join("|"));
  assert.ok(need.includes("Needs you") && need.includes("5m"), need.join("|"));
  assert.ok(c.includes("Alpha") && c.includes("Needs you"), "a card shows its project name: " + c.join("|"));
});

test("artboard rows: state colours are the artboard's (Working green, Needs you amber, Done grey, Idle muted)", () => {
  const s = setup([], { agentsList: [agent(7, { status: "working" }), agent(8, { status: "blocked" }), agent(9, { status: "done" }), agent(10)], terminalsList: [7, 8, 9, 10].map((n) => term(n)) });
  s.tick();
  click(s, "needs-shelf-working");
  const color = (id, word) => { const n = nodeOf(s, id); const w = (function f(x) { return x.kids.find((k) => k.args.child?.[0] === word) ?? x.kids.map(f).find(Boolean); })(n); return w.args.text_color[0]; };
  assert.equal(color("need-agent/t7", "Working"), "#4ade80");
  assert.equal(color("need-agent/t8", "Needs you"), "#f5b544");
  assert.equal(color("need-agent/t9", "Done"), "#a2a2ab");
  assert.equal(color("need-agent/t10", "Idle"), "#8e8e98");
});

test("artboard rows: 14 px semibold title, 12 px sub line, 8x10 padding, radius 10, row gap 3; the list is inset 8 with gap 2", () => {
  const s = setup([], { agentsList: [agent(7)], terminalsList: [term(7)] });
  s.tick();
  const row = nodeOf(s, "need-agent/t7");
  assert.deepEqual([row.args.rounded?.[0], row.args.px?.[0], row.args.py?.[0], row.args.gap?.[0]], [10, 10, 8, 3]);
  const list = nodeOf(s, "needs-list");
  assert.deepEqual([list.args.px?.[0], list.args.gap?.[0]], [8, 2]);
  const kids = (function all(x) { return [x, ...x.kids.flatMap(all)]; })(row);
  assert.ok(kids.some((k) => k.args.text_size?.[0] === 14 && k.calls.includes("font_semibold")), "title");
  assert.ok(kids.some((k) => k.args.text_size?.[0] === 12 && k.args.child?.[0] === "claude-code · t7"), "sub line");
});

test("icons are the outline SVGs of the mod (ellipsis, clock), not text glyphs; the files exist", () => {
  for (const f of ["ellipsis.svg", "clock.svg", "chevron-right.svg", "chevron-down.svg"]) assert.ok(existsSync(new URL(`../drover-needs/icons/${f}`, import.meta.url)), f);
  const s = setup([card(1)]);
  hover(s, "need-T-1");
  for (const id of ["needact-menu-T-1", "needact-snooze-T-1"]) {
    const n = nodeOf(s, id);
    assert.ok(n.kids.some((k) => k.calls.includes("size")) && !textsOf(n).some((x) => /[◷⋯]/.test(x)), id);
  }
});

test("row menu is a framed popup: width 250, padding 6, radius 10, separators, Settle / Snooze / Mark unread, Open room, Open card", () => {
  const s = setup([card(1)], { agentsList: [agent(7)], terminalsList: [term(7, { turn: 2 })] });
  s.tick();
  click(s, "needact-menu-T-1");
  const m = nodeOf(s, "needmenu-T-1");
  assert.deepEqual([m.args.w?.[0], m.args.p?.[0], m.args.rounded?.[0]], [250, 6, 10]);
  assert.equal(m.args.role?.[0], "menu");
  const ids = (function all(x) { return [x.id, ...x.kids.flatMap(all)]; })(m).filter(Boolean);
  for (const id of ["needmenu-settle-T-1", "needmenu-snooze-T-1", "needmenu-room-T-1", "needmenu-card-T-1"]) assert.ok(ids.includes(id), id);
  assert.ok(ids.some((i) => i.startsWith("needmenu-sep-")), "a separator");
  click(s, "needmenu-card-T-1");
  assert.equal(s.overlays.at(-1)?.props.edit, "T-1", "Open card opened the editor");
  click(s, "needact-menu-agent/t7");
  const am = (function all(x) { return [x.id, ...x.kids.flatMap(all)]; })(nodeOf(s, "needmenu-agent/t7")).filter(Boolean);
  assert.ok(am.includes("needmenu-unread-agent/t7") && am.includes("needmenu-room-agent/t7") && !am.includes("needmenu-card-agent/t7"));
});

const key = (s, k, id = "needs-root") => { const n = nodeOf(s, id); const c = s.fresh(); try { n.args.on_key_down[0]({ key: k, keystroke: k, modifiers: {} }, c); } finally { c.dead = true; } };

test("keyboard: down/up move through rows, buttons, shelf headers; Enter and Space activate; every control has a role and an accessible name", () => {
  const s = setup([card(1), card(2)], { inbox: { "T-2": { settled: "5:0" } } });
  assert.equal(nodeOf(s, "needs-root").args.track_focus?.length, 1, "the page holds the keyboard");
  key(s, "down"); // first stop: the first row
  key(s, "enter"); // opens the card
  assert.ok(s.runs.length >= 1, "Enter on a row opens it");
  const before = s.runs.length;
  for (let i = 0; i < 20 && !IDS(s).includes("needs-shelf-settled-focus"); i++) { key(s, "down"); if (nodeOf(s, "needs-shelf-settled").args.bg) break; }
  key(s, " ");
  assert.ok(IDS(s).includes("need-T-2"), "Space on the shelf header opens the shelf");
  assert.equal(s.runs.length, before);
  for (const id of ["needs-shelf-settled", "needact-menu-T-1"]) { const n = nodeOf(s, id); assert.equal(n.args.role?.[0], "button", id); assert.ok(n.args.accessibility_label?.[0], id); }
});

test("keyboard: a menu opened from the keyboard takes the cursor, Down/Enter pick an entry, Escape closes it and returns to its row", () => {
  const s = setup([card(1)], { agentsList: [agent(7)], terminalsList: [term(7)] });
  s.tick();
  let guard = 0;
  while (!(nodeOf(s, "needact-menu-T-1").args.bg) && guard++ < 30) key(s, "down");
  key(s, "enter");
  assert.ok(IDS(s).includes("needmenu-T-1"), "the menu opened");
  key(s, "escape");
  assert.ok(!IDS(s).includes("needmenu-T-1"), "Escape closes it");
  key(s, "enter");
  assert.ok(IDS(s).includes("needmenu-T-1"));
  key(s, "enter"); // the first entry: Settle
  assert.match(s.raw[INBOX_KEY]["T-1"].settled, /^\d+:0$/);
});

test("keyboard: Snooze presets open from the keyboard and Escape closes them", () => {
  const s = setup([card(1)]);
  let guard = 0;
  while (!(nodeOf(s, "needact-menu-T-1").args.bg) && guard++ < 30) key(s, "down");
  key(s, "enter"); key(s, "down"); key(s, "enter"); // Snooze ›
  assert.ok(IDS(s).some((i) => i.startsWith("needact-snooze-at-T-1-")), "presets open");
  key(s, "escape");
  assert.ok(!IDS(s).some((i) => i.startsWith("needact-snooze-at-T-1-")));
});

// ===== Round 2 review: Open card, the first menu render, the active descendant, distinct preset names =====
test("Open card opens the card editor (never agent.focus), also when the card's agent is live", () => {
  const s = setup([card(1, { agent: "t9" })], BLOCKED);
  s.tick();
  click(s, "needact-menu-T-1");
  click(s, "needmenu-card-T-1");
  assert.equal(s.overlays.length, 1);
  assert.equal(s.overlays[0].mod, "drover-todos");
  assert.equal(s.overlays[0].props.edit, "T-1");
  assert.ok(!s.runs.some(([cmd]) => cmd === "agent.focus"), "no agent.focus");
  assert.ok(!IDS(s).includes("needmenu-T-1"), "the menu closes");
});

test("the first render after a menu opens from the keyboard already highlights its first entry (no second render needed)", () => {
  const s = setup([card(1)]);
  let guard = 0;
  while (!nodeOf(s, "needact-menu-T-1").args.bg && guard++ < 30) key(s, "down");
  key(s, "enter"); // opens the menu; the next render is the first one with it
  const first = nodeOf(s, "needmenu-settle-T-1"); // exactly one render
  assert.ok(first.args.bg, "Settle is highlighted in the first tree");
  assert.ok(!nodeOf(s, "needmenu-snooze-T-1").args.bg, "only one entry is");
  key(s, "enter");
  assert.match(s.raw[INBOX_KEY]["T-1"].settled, /^\d+:0$/, "and Enter acts on what is highlighted");
});

test("the first render after the presets open from the keyboard highlights the first preset", () => {
  const s = setup([card(1)]);
  let guard = 0;
  while (!nodeOf(s, "needact-menu-T-1").args.bg && guard++ < 30) key(s, "down");
  key(s, "enter"); key(s, "down"); key(s, "enter");
  assert.ok(nodeOf(s, "needact-snooze-at-T-1-0").args.bg);
});

test("the highlighted stop is announced as the active descendant (rows, buttons, menu entries, shelf headers); the others are not", () => {
  const s = setup([card(1), card(2)], { inbox: { "T-2": { settled: "5:0" } } });
  key(s, "down");
  assert.ok(nodeOf(s, "need-T-1").calls.includes("aria_active_descendant"));
  assert.ok(!nodeOf(s, "needact-menu-T-1").calls.includes("aria_active_descendant"));
  let guard = 0;
  while (!nodeOf(s, "needs-shelf-settled").calls.includes("aria_active_descendant") && guard++ < 30) key(s, "down");
  assert.ok(guard < 30, "the shelf header can hold the cursor and is announced");
  const m = setup([card(1)]);
  guard = 0;
  while (!nodeOf(m, "needact-menu-T-1").calls.includes("aria_active_descendant") && guard++ < 30) key(m, "down");
  key(m, "enter");
  assert.ok(nodeOf(m, "needmenu-settle-T-1").calls.includes("aria_active_descendant"));
});

test("each Snooze preset has its own accessible name", () => {
  const s = setup([card(1)]);
  hover(s, "need-T-1");
  click(s, "needact-snooze-T-1");
  const ids = IDS(s).filter((i) => i.startsWith("needact-snooze-at-T-1-"));
  const names = ids.map((id) => nodeOf(s, id).args.accessibility_label?.[0]);
  assert.ok(ids.length >= 2);
  assert.equal(new Set(names).size, names.length, names.join("|"));
  assert.ok(names.every((n) => /^Snooze .+/.test(n) && n !== "Hide it until then"));
  assert.ok(names.includes("Snooze In 1 h"));
});

// ===== Round 3: one active descendant in the first tree after a popup opens =====
const activeCount = (n) => (n.calls.includes("aria_active_descendant") ? 1 : 0) + n.kids.reduce((a, k) => a + activeCount(k), 0);

test("the first render after a menu opens has exactly one active descendant (the first entry), not the old trigger as well", () => {
  const s = setup([card(1)]);
  let guard = 0;
  while (!nodeOf(s, "needact-menu-T-1").args.bg && guard++ < 30) key(s, "down");
  assert.equal(activeCount(nodeOf(s, "needs-root")), 1, "before: the trigger only");
  key(s, "enter");
  const root = nodeOf(s, "needs-root"); // exactly one render
  assert.equal(activeCount(root), 1);
  assert.ok(find(root, "needmenu-settle-T-1").calls.includes("aria_active_descendant"));
  assert.ok(!find(root, "needact-menu-T-1").calls.includes("aria_active_descendant"));
});

test("the first render after the presets open has exactly one active descendant (the first preset)", () => {
  const s = setup([card(1)]);
  let guard = 0;
  while (!nodeOf(s, "needact-menu-T-1").args.bg && guard++ < 30) key(s, "down");
  key(s, "enter"); key(s, "down"); key(s, "enter");
  const root = nodeOf(s, "needs-root");
  assert.equal(activeCount(root), 1);
  assert.ok(find(root, "needact-snooze-at-T-1-0").calls.includes("aria_active_descendant"));
});

test("opening the presets with the mouse on another row leaves no stale active descendant on the old stop", () => {
  const s = setup([card(1), card(2)]);
  key(s, "down"); // the cursor sits on the first row
  hover(s, "need-T-2");
  click(s, "needact-snooze-T-2");
  assert.equal(activeCount(nodeOf(s, "needs-root")), 1);
});
