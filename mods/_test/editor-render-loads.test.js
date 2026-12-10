// T-MXGQ41KUCVP: one task-editor render used to load + normalise the whole store 6+ times (liveTarget x4, liveName x2, ...)
// and hit the host's time budget ("interrupted"). A render reads the store once, whatever the card count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const { Editor } = await import(new URL("../drover-todos/main.js", import.meta.url).href);

const T = (id, over = {}) => ({ id, title: id, desc: "", priority: "P2", tags: [], column: "todo", archived: false, agent: null, source: null, assignee: null, notes: [], run: null, created: 1, updated: 1, ...over });
const CFG = { agents: [{ id: "claude", name: "Claude", command: "claude", soul: "", instructions: "" }], squads: [] };

const setup = (n, live) => {
  const notes = [{ id: "N-000001", text: "hello", at: 1, by: "you" }];
  const tasks = [T("T-E", live ? { agent: "t9", run: "R1" } : {}), ...Array.from({ length: n }, (_, i) => T(`T-${i + 1}`, { notes }))];
  const raw = { "drover.tasks": tasks, "drover.agents": CFG, "drover.runs": live ? [{ id: "R1", task: "T-E", name: "S", started: 1, terminals: [{ address: "t9", name: "Wrangler", role: "leader", started: 1 }] }] : [] };
  const reads = {};
  const state = new Proxy(raw, { get(o, k) { if (typeof k === "string") reads[k] = (reads[k] ?? 0) + 1; return o[k]; } });
  globalThis.__host = { appHome: "/tmp/none", props: { overlay: "o", edit: "T-E", column: "todo" }, state, notified: [], terminals: live ? [{ address: "t9" }] : [], exec: async () => ({ code: 0 }) };
  globalThis.__host.closeOverlay = () => {}; globalThis.__host.openOverlay = () => {};
  const e = new Editor({ focus_handle: () => ({}), timer: { after() {} }, notify() {} });
  return { e, reads };
};
const render = (e) => { globalThis.__rec = { ids: [], texts: [], md: [], textareas: [] }; try { e.render({ notify() {}, listener: () => () => {} }); return globalThis.__rec; } finally { globalThis.__rec = null; } };

for (const live of [false, true]) {
  test(`editor render (${live ? "live agent" : "no agent"}): the task store is read once, however many cards`, () => {
    const seen = [3, 300].map((n) => { const { e, reads } = setup(n, live); render(e); for (const k in reads) delete reads[k]; const r = render(e); return { tasks: reads["drover.tasks"] ?? 0, texts: r.texts }; });
    assert.ok(seen[0].tasks <= 1, `drover.tasks reads per render: ${seen[0].tasks}`);
    assert.equal(seen[1].tasks, seen[0].tasks, "300 cards read what 3 cards read");
    if (live) assert.ok(seen[0].texts.includes("Will send to Wrangler"), "the picker still shows the live recipient");
  });
}

test("editor render: the snapshot is not kept; the next render sees a changed store", () => {
  const { e } = setup(2, true);
  assert.ok(render(e).texts.includes("Will send to Wrangler"));
  globalThis.__host.state["drover.runs"] = [];
  globalThis.__host.state["drover.tasks"] = globalThis.__host.state["drover.tasks"].map((t) => (t.id === "T-E" ? { ...t, agent: null, run: null } : t));
  assert.ok(!render(e).texts.includes("Will send to Wrangler"));

});

test("editor render: the first render (context refresh with a spawn) and a render with Labels open also read the store once", () => {
  for (const open of [false, true]) {
    const { e, reads } = setup(50, true);
    const cx = { notify() {}, listener: () => () => {}, spawn() {}, timer: { after() {} } };
    if (open) e.menu = "labels";
    for (const k in reads) delete reads[k]; // the constructor read is not a render read
    globalThis.__rec = { ids: [], texts: [], md: [], textareas: [] };
    try { e.render(cx); } finally { globalThis.__rec = null; }
    assert.ok((reads["drover.tasks"] ?? 0) <= 1, `${open ? "labels open" : "first render"}: drover.tasks reads ${reads["drover.tasks"]}`);
  }
});
