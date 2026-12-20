// FP4 review round 2 (T-MXTPTG5M3YS): a handler must use the Context its own event gives it, never the render Context (it is valid only during the render call).
// The render Context here throws once render has returned. The Projects Queue switch is tested end to end; every handler of every page this card built
// is fired with a fresh event Context and none may touch the render one.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";
import { until } from "./stubs/until.js";

register("./hooks.js", import.meta.url);
const NOW = Date.now(), MIN = 60000;
const H = globalThis.__host = { props: {}, state: {}, notified: [], readTextFile: async () => null, exec: async () => ({ code: 0, stdout: "[]", stderr: "" }), appHome: "/h", home: "/h/u", layout: null, run: () => {}, terminals: [], agents: [], spaces: [] };
const C = await import("../_lib/config.js");
const { default: Projects } = await import("../drover-projects/main.js");
const { default: Runs } = await import("../drover-runs/main.js");
const { default: Wakeups } = await import("../drover-wakeups/main.js");
const { default: Agents } = await import("../drover-agents/main.js");

const walk = (n, out = []) => { out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
// The Context a render call receives: every use after the render has returned throws.
const renderCx = () => {
  let live = true;
  const use = (what) => { if (!live) throw new Error(`render Context used after render: ${what}`); };
  const cx = new Proxy({}, { get: (_t, k) => { use(String(k)); return k === "timer" ? { every: () => use("timer.every"), after: () => use("timer.after") } : () => use(String(k)); } });
  return { cx, expire: () => { live = false; } };
};
const eventCx = () => { const e = { spawned: 0, notified: 0, notify() { e.notified++; }, stop_propagation() {}, write_to_clipboard() {}, timer: { every() {}, after() {} }, spawn: (fn) => { e.spawned++; return Promise.resolve().then(() => fn(e)); } }; return e; };
const initCx = { notify() {}, spawn: () => Promise.resolve(), write_to_clipboard() {}, timer: { every() {}, after() {} } };
// Render once with the expiring Context, then hand the tree back.
const drawWith = (v) => { const r = renderCx(); globalThis.__rec = { ids: [], texts: [] }; try { const root = v.render(r.cx); r.expire(); return root[NODE]; } finally { globalThis.__rec = undefined; } };
const find = (root, id) => walk(root).find((n) => n.id === id);

beforeEach(() => { C.resetCache(); for (const m of ["drover-projects", "drover-runs", "drover-wakeups", "drover-agents"]) C.setSettings(m, {}); });

test("Projects: the rendered Queue switch turns the queue on and off with its event Context (the render Context is expired)", async () => {
  H.state = { "drover.projects": [{ id: "P-1", name: "App", repos: [{ path: "/r/app", default: true }], folders: [], branch: "main", created: Date.now() }], "drover.tasks": [], "drover.runs": [], "drover.wakeups": [] };
  const v = new Projects(); v.init({}, initCx);
  const root = drawWith(v);
  const sw = find(root, "queue-P-1");
  assert.ok(sw, "the switch is drawn");
  const ev = eventCx();
  sw.args.on_change[0](true, ev); // throws when the render Context is used
  await until(() => H.state["drover.projects"][0].queue === true, "queue on");
  assert.equal(ev.spawned, 1, "the work was spawned from the event Context");
  const sw2 = find(drawWith(v), "queue-P-1");
  const ev2 = eventCx();
  sw2.args.on_change[0](false, ev2);
  await until(() => H.state["drover.projects"][0].queue === undefined, "queue off");
  assert.deepEqual(find(drawWith(v), "queue-P-1").args.disabled, [false], "the busy latch is released");
});

// Every handler of a page, fired with a fresh event Context. A handler may do anything its own code does; it must not reach the render Context.
function fireAll(root, label) {
  let fired = 0;
  for (const n of walk(root)) for (const [name, make] of [["on_click", () => [{}]], ["on_change", () => [true]], ["on_key_down", () => [{ key: "x" }]], ["on_hover", () => [true]]]) {
    for (const h of n.args?.[name] ?? []) {
      if (typeof h !== "function") continue;
      try { h(...make(), eventCx()); fired++; } catch (e) { assert.ok(!/render Context used after render/.test(String(e?.message)), `${label}: ${n.id ?? "(no id)"} ${name}: ${e.message}`); }
    }
  }
  assert.ok(fired > 3, `${label}: handlers were fired (${fired})`);
}

test("Projects: no handler uses the render Context", () => {
  H.state = { "drover.projects": [{ id: "P-1", name: "App", repos: [{ path: "/r", default: true }], folders: [], branch: "main", queue: true }], "drover.tasks": [], "drover.runs": [], "drover.wakeups": [] };
  const v = new Projects(); v.init({}, initCx);
  fireAll(drawWith(v), "projects");
});
test("Wakeups: no handler uses the render Context", () => {
  H.state = { "drover.wakeups": [{ id: "W-1", name: "", text: "check", target: "T-1", status: "scheduled", enabled: true, due: NOW + 8 * MIN, created: 1 }, { id: "W-2", name: "", text: "old", target: "T-1", status: "sent", enabled: false, due: NOW, created: 1, at: NOW }], "drover.tasks": [], "drover.runs": [], "drover.projects": [] };
  const v = new Wakeups(); v.init({}, initCx);
  fireAll(drawWith(v), "wakeups");
});
test("Squads: no handler uses the render Context", () => {
  H.state = { "drover.agents": { agents: [{ id: "cto", name: "CTO", command: "claude", soul: "", instructions: "", version: 1 }], squads: [{ id: "eng", name: "Engineering", leader: "cto", version: 1, members: [] }] }, "drover.projects": [] };
  const v = new Agents(); v.init({}, initCx);
  fireAll(drawWith(v), "squads");
});
test("Runs: no handler uses the render Context (a needs-you card, a live row, an ended row)", () => {
  const mk = (id, status, ended) => ({ id: `R${id}`, task: `T-${id}`, project: "P", started: NOW - 20 * MIN, ...(ended ? { ended: NOW - MIN } : {}), space: `sp-${id}`, terminals: [{ address: `t${id}`, name: `L${id}`, role: "leader", agent: "claude", started: NOW - 20 * MIN }] });
  const list = [mk("1", "blocked"), mk("2", "working"), mk("3", "idle", true)];
  H.terminals = [{ address: "t1" }, { address: "t2" }]; H.agents = [{ address: "t1", status: "blocked" }, { address: "t2", status: "working" }];
  H.state = { "drover.runs": list, "drover.tasks": list.map((r) => ({ id: r.task, title: `card ${r.id}`, column: "doing", project: "P" })), "drover.projects": [{ id: "P", name: "Alpha", repos: [], folders: [], branch: "main" }] };
  const v = new Runs(); v.init({}, initCx);
  v.open.add("R2"); v.open.add("R3");
  v.cache.refresh();
  fireAll(drawWith(v), "runs");
});
