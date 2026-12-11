// S1 (#145): the tab bar after the nav took over. It keeps tabs, +, Tasks and close; the Drover menu, Agents N and the needs chip are gone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], exec: async () => ({ code: 0 }) };
const Tabs = (await import(new URL("../drover-tabs/main.js", import.meta.url).href)).default;
const C = await import(new URL("../_lib/config.js", import.meta.url).href);
const IO = await import(new URL("../_lib/io.js", import.meta.url).href);

const P = { id: "P-1", name: "Alpha", repos: [], folders: [], branch: "main" };
const waiting = (i) => ({ id: `T-${i}`, title: `card ${i}`, column: "doing", priority: "P2", tags: [], created: i, updated: i, project: P.id, archived: false, agent: `t${100 + i}`, run: null, notes: [], desc: "", assignee: null, source: null });
const NAVBOX = { id: "nav", type: "block", size: { px: 64 } }, SIDE = { id: "sidebar", type: "column", size: { px: 268 } };

function bar({ layout, window = null, tabs = [{ id: "t1", name: "Work", active: true }] } = {}) {
  C.resetCache(); for (const m of ["drover-tasks", "drover-tabs"]) C.setSettings(m, {});
  IO.resetRemoteWriter();
  globalThis.__host = {
    props: {}, notified: [], home: "/h", appHome: "/nowhere", state: { "drover.tasks": [waiting(1), waiting(3)], "drover.projects": [P], "drover.runs": [] },
    focused: { terminal: "t1", cwd: "/x", space: null }, spaces: [{ id: "s1", active: true, tabs }], panes: [{ tab: "t1", mod: "drover-board" }], agents: [{ address: "t9", status: "blocked", seq: 1 }], terminals: [],
    layout: layout ?? { id: "root", type: "row", children: [{ id: "drover", hidden: false }] }, window, settings: { zoom: 1 },
    exec: async () => ({ code: 1, stdout: "", stderr: "" }), hc: async () => ({ code: 1, stdout: "", stderr: "" }), readTextFile: async () => null, writeTextFile: async () => {}, watchFolder: async () => {}, run: () => {}, openOverlay: () => "ov", setBadge: () => {},
  };
  const cx = { notify() {}, stop_propagation() {}, spawn() {}, focus_handle: () => ({ focus() {} }), timer: { every() {}, after() {} } };
  const v = new Tabs(); v.init({}, cx);
  globalThis.__rec = { ids: [], texts: [] };
  try { const root = v.render(cx)[NODE]; return { root, ...globalThis.__rec }; } finally { globalThis.__rec = undefined; }
}

test("the bar keeps the tabs, +, Tasks and the close button", () => {
  const r = bar({ window: { platform: "macos", titlebar: "none", buttons: true } });
  for (const id of ["tab-t1", "tab-new", "tasks", "close-window"]) assert.ok(r.ids.includes(id), id);
});

test("the Drover menu, the Agents N capsule and the needs chip are gone, even with a blocked agent and waiting cards", () => {
  const r = bar();
  assert.deepEqual(r.ids.filter((i) => ["drover", "agents", "needs-chip"].includes(i)), []);
  assert.ok(!r.texts.some((x) => /Drover ▾|^Agents \d/.test(x)), "no menu or agent label text");
  assert.ok(!r.texts.includes("2"), "the Needs count is not in this bar: it lives in the switch tab and the Dock badge");
});

test("the left padding clears the traffic lights only by what reaches past the nav and the sidebar", () => {
  const win = { platform: "macos", titlebar: "none", fullscreen: false };
  const pad = (children) => bar({ window: win, layout: { id: "root", traffic_lights: [12, 16], children } }).root.args.pl[0];
  assert.equal(pad([NAVBOX, SIDE, { id: "drover" }]), 10, "nav + sidebar cover the lights: the minimum");
  assert.equal(pad([NAVBOX, { ...SIDE, hidden: true }, { id: "drover" }]), 12, "the sidebar hidden: only the nav covers the lights");
  assert.equal(pad([{ ...NAVBOX, hidden: true }, { ...SIDE, hidden: true }, { id: "drover" }]), 76, "nothing covers them");
});
