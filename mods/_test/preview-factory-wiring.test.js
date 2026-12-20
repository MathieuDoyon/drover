// Preview wiring of F5 (factory URL setting) and F6 (factory bar) into the FP4 Squads page (T-MXU92EA1SJ0).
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
  H.state = { "drover.agents": { agents: [], squads: [] }, "drover.projects": [] };
});

// Preview merge wiring (T-MXU92EA1SJ0): F5 saves the factory URL in the config store, F6's bar/import must read that same value.
test("factoryServices.url reads the URL the Settings page saves (drover.config), then the older shared key", async () => {
  const IO = await import("../_lib/io.js");
  H.state = {};
  assert.equal(IO.factoryServices.url(), "");
  H.state["drover.factory.url"] = " https://github.com/acme/old/tree/main/factory ";
  assert.equal(IO.factoryServices.url(), "https://github.com/acme/old/tree/main/factory");
  H.state["drover.config"] = { "drover-config": { factory_url: "https://github.com/acme/new/tree/main/factory" } };
  assert.equal(IO.factoryServices.url(), "https://github.com/acme/new/tree/main/factory");
});

test("the Squads table lists a factory-only squad with Source and Status, and offers no ▶ Start for it", async () => {
  const { factoryTree } = await import("../_lib/factory-export.js");
  const full = { agents: [{ id: "cto", name: "CTO", command: "claude", soul: "", instructions: "", version: 1 }],
    squads: [{ id: "newcrew", name: "New Crew", leader: "cto", version: 1, members: [{ agent: "cto", role: "Lead" }] }] };
  const files = factoryTree(full, { souls: { cto: "# Soul: CTO (x)\nText.\n", _herd: "# Herd\n" }, name: "T" }).files;
  v = new Agents(); v.init({}, cx);
  v.started = true; // the bar is under test, not the fetch
  v.bar = { loaded: true, snapshot: { files } };
  const o = draw(v);
  assert.ok(o.ids.includes("s-newcrew") && o.ids.includes("status-newcrew"), "the factory-only row is drawn");
  assert.ok(!o.ids.includes("go-s-newcrew"), "no Start for a squad you do not have");
  assert.ok(o.texts.includes("Source") && o.texts.includes("New in factory") && o.texts.includes("Factory"));
  assert.ok(!o.ids.includes("empty"), "the empty hint is not shown while the factory has rows");
});
