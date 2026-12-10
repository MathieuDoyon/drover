// The Agent and Squad editors must scroll (T-MX9FK6VPSB4): with many agents the Squad dialog grew past the window and Save/Cancel/Delete were out of reach.
// Same idiom as the working dialogs and project-editor-scroll.test.js: a body with flex_1 + min_h(0) + overflow_y_scrollbar, a flex_none footer, a root with h_full,
// and the dialog opened with a definite height.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import fs from "node:fs";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const { default: Agents } = await import("../drover-agents/main.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);
(await import("../_lib/config.js")).setSettings("drover-agents", {});
const findNode = (n, id) => (n.id === id ? n : n.kids.map((k) => findNode(k, id)).find(Boolean));

const AGENTS = Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, name: `Agent ${i}`, command: "claude", instructions: "", version: 1, envLog: [] }));
const SQUAD = { id: "s1", name: "Big", version: 1, leader: "a0", members: AGENTS.slice(1, 6).map((a) => ({ agent: a.id, role: "r" })) };

async function open(props) {
  const host = globalThis.__host = { props: { overlay: "ov1", ...props }, state: { "drover.agents": { agents: AGENTS, squads: [SQUAD] } }, notified: [], closeCalls: [], home: "/h", closeOverlay() {}, readTextFile: async () => null, exec: async () => ({ code: 0 }) };
  const cx = { timer: { after() {}, every() {} }, notify() {}, stop_propagation() {}, spawn: (fn) => Promise.resolve().then(() => fn(cx)) };
  const v = new Agents();
  v.init({}, cx);
  if (v.dialog.probeLessons) await until(() => v.dialog.lessonsChecked === true, "lessons checked");
  globalThis.__rec = { ids: [], texts: [] };
  try { return { root: v.dialog.render(cx)[NODE], host }; } finally { globalThis.__rec = undefined; }
}

const check = (root, footerIds, fieldIds) => {
  assert.ok(root.calls.includes("h_full"), "the root has a definite height (h_full)");
  const body = root.kids.find((k) => k.calls.includes("overflow_y_scrollbar"));
  assert.ok(body, "there is a scrolling body");
  for (const c of ["flex_1", "min_h"]) assert.ok(body.calls.includes(c), `the body has ${c}`);
  assert.deepEqual(body.args.min_h, [0]);
  const footer = root.kids.find((k) => footerIds.every((id) => findNode(k, id)));
  assert.ok(footer && footer !== body, "the footer is a direct child of the root, outside the body");
  assert.ok(footer.calls.includes("flex_none"), "the footer does not shrink");
  for (const id of footerIds) assert.ok(!findNode(body, id), `${id} stays outside the scroll`);
  for (const id of fieldIds) assert.ok(findNode(body, id), `${id} is inside the scroll body`);
};

test("Squad editor: chips and roles scroll, Delete/Cancel/Save stay in a fixed footer", async () => {
  const { root } = await open({ squad: "s1" });
  check(root, ["del", "cancel", "save"], ["l-a0", "l-a39", "m-a0", "m-a39"]);
});

test("Agent editor: the form scrolls, Delete/Cancel/Save stay in a fixed footer", async () => {
  const { root } = await open({ agent: "a0" });
  check(root, ["del", "cancel", "save"], ["add-env", "open-lessons"]);
});

test("both editors are opened with a definite height", () => {
  const src = fs.readFileSync(new URL("../drover-agents/main.js", import.meta.url), "utf8");
  assert.match(src, /dialog\(\{ agent: a\.id \}, false, true\)/);
  assert.match(src, /dialog\(\{ squad: s\.id \}, false, true\)/);
  assert.match(src, /dialog\(\{ agent: null \}, false, true\)/);
  assert.match(src, /dialog\(\{ squad: null \}, false, true\)/);
  assert.match(src, /const dialog = \(p, wide, tall = wide\)/);
});
