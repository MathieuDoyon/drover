// T-MXXLAJ9E244: the Edit/Create Agent dialog owns the Main coordinator toggle.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
let host;
beforeEach(() => {
  host = globalThis.__host = {
    appHome: "/app", home: "/h", props: {}, state: {}, notified: [], closeOverlay() {}, exec: async () => ({ code: 0, stdout: "" }), readTextFile: async () => null,
  };
});
const { default: Agents } = await import("../drover-agents/main.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const cx = { notify() {}, spawn() {}, timer: { every() {}, after() {} } };
const agent = (id, extra = {}) => ({ id, name: id.toUpperCase(), command: "claude", instructions: "", version: 1, ...extra });
const open = (id) => {
  host.props = { overlay: "ov", agent: id };
  const v = new Agents();
  v.init({}, cx);
  return v.dialog;
};
const nodes = (n, out = []) => { if (!n) return out; out.push(n); for (const k of n.kids ?? []) nodes(k, out); return out; };
const click = (root, id) => {
  const node = nodes(root[NODE]).find((x) => x.id === id);
  assert.ok(node, `missing #${id}`);
  node.args.on_click[0]({}, cx);
};

test("editor toggle: enabling Main coordinator on B clears A in the same save", () => {
  host.state["drover.agents"] = { agents: [agent("a", { coordinator: true }), agent("b")], squads: [] };
  const ed = open("b");
  globalThis.__rec = { ids: [], texts: [] };
  const root = ed.render(cx);
  assert.ok(globalThis.__rec.ids.includes("main-coordinator"));
  assert.ok(globalThis.__rec.texts.some((x) => x.includes("Main coordinator")));
  click(root, "main-coordinator");
  globalThis.__rec = null;
  ed.name.set_value("B");
  ed.save(cx);
  const saved = host.state["drover.agents"];
  assert.deepEqual(saved.agents.map((a) => [a.id, a.coordinator === true]), [["a", false], ["b", true]]);
});

test("editor fallback display: unmarked drover is honestly shown as the inherited coordinator", () => {
  host.state["drover.agents"] = { agents: [agent("drover", { name: "Drover" }), agent("helper")], squads: [] };
  const ed = open("drover");
  globalThis.__rec = { ids: [], texts: [] };
  ed.render(cx);
  assert.ok(globalThis.__rec.texts.some((x) => /fallback|inherited/i.test(x)), JSON.stringify(globalThis.__rec.texts));
  assert.ok(globalThis.__rec.texts.some((x) => x.includes("☑ Main coordinator")), JSON.stringify(globalThis.__rec.texts));
  globalThis.__rec = null;
});

test("editor fallback display: an explicitly marked drover cannot be toggled off into the same fallback state", () => {
  host.state["drover.agents"] = { agents: [agent("drover", { name: "Drover", coordinator: true }), agent("helper")], squads: [] };
  const ed = open("drover");
  globalThis.__rec = { ids: [], texts: [] };
  const root = ed.render(cx);
  assert.ok(globalThis.__rec.texts.some((x) => /fallback|inherited/i.test(x)), JSON.stringify(globalThis.__rec.texts));
  click(root, "main-coordinator");
  globalThis.__rec = null;
  ed.save(cx);
  assert.equal(host.state["drover.agents"].agents.find((a) => a.id === "drover").coordinator, true, "turning the mark off would still leave drover as the fallback, so the toggle must not pretend otherwise");
});
