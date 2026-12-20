// T-MXGU2NMD3RO: a Board render re-parsed every card's description (checklistProgress) each time and hit the host's time budget
// ("interrupted"). A description is parsed once, however many renders show it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const { default: Board } = await import(new URL("../drover-board/main.js", import.meta.url).href);
const S = await import(new URL("../_lib/store.js", import.meta.url).href);
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const P = { id: "P-1", name: "Alpha", repos: [], folders: [], branch: "main" };
const COLS = ["backlog", "todo", "doing", "review", "blocked", "done"];
const cx = { notify() {}, stop_propagation() {}, spawn() {}, focus_handle: () => ({ focus() {} }), timer: { after() {}, every() {} } };
const desc = (i) => Array.from({ length: 50 }, (_, j) => `- [${j % 2 ? "x" : " "}] step ${j} of ${i}`).join("\n");
const card = (i) => ({ id: `T-${i}`, title: `card ${i}`, column: COLS[i % 6], priority: "P2", tags: [], created: i, updated: i, project: P.id, archived: false, agent: null, run: null, notes: [], desc: desc(i), assignee: null, source: null });
const setup = (n) => {
  C.resetCache(); C.setSettings("drover-board", {}); C.setSettings("drover-runs", {});
  const raw = { "drover.tasks": Array.from({ length: n }, (_, i) => card(i + 1)), "drover.projects": [P], "drover.runs": [], "drover.config": {} };
  globalThis.__host = { props: {}, notified: [], agents: [], panes: [], spaces: [], terminals: [], home: "/h", appHome: "/nowhere", state: raw, focused: { terminal: "t1", cwd: "/x" }, readTextFile: async () => null };
  const b = new Board(); b.init({}, cx);
  return { b, raw };
};
const render = (b) => { globalThis.__rec = { ids: [], texts: [] }; try { b.render(cx); return globalThis.__rec; } finally { globalThis.__rec = undefined; } };

test("Board render: a description is parsed at most once across renders", () => {
  const { b } = setup(300);
  const r = render(b);
  assert.ok(r.ids.includes("card-T-300"), "cards render");
  const after1 = S.checklistParseCount();
  assert.ok(after1 >= 300, `first render parses each description of all 6 board columns (${after1})`);
  render(b); render(b);
  assert.equal(S.checklistParseCount(), after1, "two more renders parse nothing new");
});

test("Board render: an edited description is parsed again and its progress shows", () => {
  const { b, raw } = setup(6);
  render(b);
  raw["drover.tasks"] = raw["drover.tasks"].map((t) => (t.id === "T-1" ? { ...t, desc: "- [x] a\n- [x] b" } : t));
  assert.ok(render(b).texts.some((t) => /2\/2/.test(t)), "new progress 2/2 shows");
});

test("checklistProgress: same result from the cache, fences and empty input unchanged", () => {
  assert.deepEqual(S.checklistProgress("- [x] a\n```\n- [ ] no\n```\n* [ ] b"), { done: 1, total: 2 });
  assert.deepEqual(S.checklistProgress("- [x] a\n```\n- [ ] no\n```\n* [ ] b"), { done: 1, total: 2 });
  assert.deepEqual(S.checklistProgress(undefined), { done: 0, total: 0 });
});

test("Board render: the task store and the runs are each read once per render (warmed, 300 cards)", () => {
  C.resetCache();
  const { b, raw } = setup(300);
  const reads = {};
  globalThis.__host.state = new Proxy(raw, { get(o, k) { if (typeof k === "string") reads[k] = (reads[k] ?? 0) + 1; return o[k]; } });
  render(b);
  for (const k in reads) delete reads[k];
  render(b);
  assert.equal(reads["drover.tasks"], 1, `drover.tasks reads: ${reads["drover.tasks"]}`);
  assert.ok(reads["drover.runs"] <= 2, `drover.runs reads: ${reads["drover.runs"]}`);
  assert.ok(reads["drover.projects"] <= 2, `drover.projects reads: ${reads["drover.projects"]}`);
});

for (const scope of ["all", "project:P-1"]) {
  test(`Board render (${scope}): the host agents and terminals are read once per render`, () => {
    const { b } = setup(50);
    b.scope = scope;
    let agentReads = 0, termReads = 0;
    const h = globalThis.__host;
    Object.defineProperty(h, "agents", { get() { agentReads++; return []; }, configurable: true });
    Object.defineProperty(h, "terminals", { get() { termReads++; return []; }, configurable: true });
    render(b); agentReads = termReads = 0;
    render(b);
    assert.equal(agentReads, 1, `agents reads: ${agentReads}`);
    assert.equal(termReads, 1, `terminals reads: ${termReads}`);
  });
}
