// FP4 Squads page (T-MXTPTG5M3YS): the Squads | Agents switch, the table rows, the add button and ▶ Start keep their ids and behaviour. The model has its own tests (_lib/squadspage.test.js).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const H = globalThis.__host = { props: {}, state: {}, notified: [], theme: new Proxy({}, { get: (_t, k) => String(k) }), readTextFile: async () => null, exec: async () => ({ code: 0, stdout: "[]", stderr: "" }), appHome: "/h", layout: null, run: () => {} };
const C = await import("../_lib/config.js");
const { default: Agents } = await import("../drover-agents/main.js");
const cx = { notify() {}, spawn: () => Promise.resolve(), timer: { every() {} } };
const walk = (n, out = []) => { out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
const draw = (v) => { globalThis.__rec = { ids: [], texts: [] }; try { const root = v.render(cx); return { root: root[NODE], ids: [...globalThis.__rec.ids], texts: [...globalThis.__rec.texts] }; } finally { globalThis.__rec = undefined; } };
const nodeOf = (o, id) => walk(o.root).find((n) => n.id === id);
let v;
beforeEach(() => {
  C.resetCache(); C.setSettings("drover-agents", {});
  H.props = {};
  H.state = { "drover.agents": { agents: [{ id: "cto", name: "CTO", command: "claude", soul: "", instructions: "", version: 1 }, { id: "qa", name: "QA", command: "codex", soul: "", instructions: "", version: 2 }],
    squads: [{ id: "eng", name: "Engineering", leader: "cto", version: 1, members: [{ agent: "qa", role: "QA" }] }] }, "drover.projects": [] };
  v = new Agents(); v.init({}, cx);
});

test("default: Squads tab with counts, a squad row, '+ New squad'; no agent row", () => {
  const o = draw(v);
  assert.ok(o.texts.includes("Squads · 1") && o.texts.includes("Agents · 2") && o.texts.includes("+ New squad"));
  assert.ok(o.ids.includes("s-eng") && o.ids.includes("go-s-eng") && !o.ids.includes("a-cto"));
  assert.deepEqual(nodeOf(o, "tab-squads").args.pressed, [true]);
  assert.deepEqual(nodeOf(o, "tab-agents").args.accessibility_label, ["Agents · 2"]);
});
test("the Agents tab lists the agents and offers '+ New agent'; the squads tab comes back", () => {
  nodeOf(draw(v), "tab-agents").args.on_change[0](true, cx);
  const o = draw(v);
  assert.ok(o.ids.includes("a-cto") && o.ids.includes("a-qa") && o.ids.includes("go-a-cto") && !o.ids.includes("s-eng"));
  assert.ok(o.texts.includes("+ New agent") && o.texts.includes("Agent"));
  nodeOf(o, "tab-squads").args.on_change[0](true, cx);
  assert.ok(draw(v).ids.includes("s-eng"));
});
test("kept: Export, Import, the Opens-in project chips, the Drover sidebar button; no default-herd button", () => {
  const o = draw(v);
  for (const id of ["export", "import", "in-space", "drover-sidebar"]) assert.ok(o.ids.includes(id), id);
  assert.ok(!o.ids.includes("defaults"));
});
test("no squads: the empty hint, still the add button", () => {
  H.state["drover.agents"] = { agents: [], squads: [] };
  const o = draw(v);
  assert.ok(o.ids.includes("empty") && o.texts.includes("No squads yet. Press + New squad, or set a factory and review its import."));
});
