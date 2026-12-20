// FP4 review round 1 (T-MXTPTG5M3YS): the page switch and the Drover sidebar button announce a name and a state (the kit's controlled Switch / Toggle),
// the on-knob is the light foreground, and the Projects table is proportional inside an x-scroll container.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { NODE } from "./stubs/el.js";

register("./hooks.js", import.meta.url);
const T = new Proxy({}, { get: (_t, k) => String(k) }); // every token reads as its own name, so a test sees WHICH token was used
let ran;
const host = globalThis.__host = { props: {}, state: {}, notified: [], theme: T, layout: null, run: (...a) => ran.push(a) };
const { pageSwitch, sidebarButton, showChip } = await import("../_lib/ui.js");
const cx = { notify() {}, stop_propagation() {} };
const walk = (n, out = []) => { out.push(n); for (const k of n.kids ?? []) walk(k, out); return out; };
const draw = (make) => { globalThis.__rec = { ids: [], texts: [] }; try { return make()[NODE]; } finally { globalThis.__rec = undefined; } };
beforeEach(() => { ran = []; host.layout = { id: "root", children: [{ id: "drover", hidden: false }] }; });

test("switch: controlled checked state, the project's accessible name, and a change toggles", () => {
  let fired = 0;
  const n = draw(() => pageSwitch(T, "queue-P-1", true, () => { fired++; }, { label: "Queue App" }));
  assert.deepEqual([n.id, n.args.checked, n.args.accessibility_label], ["queue-P-1", [true], ["Queue App"]]);
  n.args.on_change[0](false, cx);
  assert.equal(fired, 1);
  const off = draw(() => pageSwitch(T, "queue-P-2", false, () => {}, { label: "Queue Other" }));
  assert.deepEqual([off.args.checked, off.args.accessibility_label], [[false], ["Queue Other"]]);
});
test("switch: the on-knob is the light foreground, never the primary-button ink; the off-knob is muted", () => {
  const knobBg = (on) => walk(draw(() => pageSwitch(T, "s", on, () => {}, { label: "x" }))).slice(1).find((k) => k.calls.includes("rounded_full") && k.args.bg).args.bg[0];
  assert.equal(knobBg(true), "foreground");
  assert.equal(knobBg(false), "muted");
});
test("switch: disabled is announced and drawn dim", () => {
  const n = draw(() => pageSwitch(T, "s", false, () => {}, { label: "x", disabled: true }));
  assert.deepEqual([n.args.disabled, n.args.opacity], [[true], [0.5]]);
});

test("sidebar button: named 'Drover sidebar', pressed while the drover column shows, toggles that column", () => {
  const shown = draw(() => sidebarButton(T, "mods/x/icons/clipboard-list.svg"));
  assert.deepEqual([shown.id, shown.args.accessibility_label, shown.args.pressed], ["drover-sidebar", ["Drover sidebar"], [true]]);
  shown.args.on_change[0](false, cx);
  assert.deepEqual(ran, [["layout.toggle", { id: "drover" }]]);
  host.layout = { id: "root", children: [{ id: "drover", hidden: true }] };
  assert.deepEqual(draw(() => sidebarButton(T, "i.svg")).args.pressed, [false]);
});

test("Show chip: one click goes to the next mode", () => {
  let n = 0;
  const c = draw(() => showChip(T, "Show: x ×", () => { n++; }));
  c.args.on_click[0]({}, cx);
  assert.equal(n, 1);
});

// Source contract: the Projects page uses the shared helpers (one toggle implementation) and a proportional table inside an x-scroll container.
const src = readFileSync(new URL("../drover-projects/main.js", import.meta.url), "utf8");
test("Projects page: shared helpers, artboard percentages, x-scroll, no own toggle", () => {
  for (const p of ["20%", "24%", "9%", "12%", "17%"]) assert.ok(src.includes(`"${p}"`), `column ${p}`);
  assert.ok(src.includes("overflow_x_scrollbar"), "x scroll covers header and rows");
  assert.ok(/pageSwitch\(/.test(src) && /sidebarButton\(/.test(src) && /showChip\(/.test(src), "uses the ui.js helpers");
  assert.ok(!src.includes("layout.toggle"), "the sidebar toggle lives in ui.js only");
});

// FP4 review round 2: the Runs and Wakeups tables follow the artboards' proportions inside one x-scroll container (header, rows and actions move together).
const srcOf = (mod) => readFileSync(new URL(`../${mod}/main.js`, import.meta.url), "utf8");
for (const [mod, pcts] of [["drover-runs", ["13%", "30%", "15%", "10%", "20%", "12%"]], ["drover-wakeups", ["9%", "27%", "18%", "14%", "12%", "10%"]]]) {
  test(`${mod}: artboard percentages and one x-scroll container with a minimum width`, () => {
    const s = srcOf(mod);
    for (const p of pcts) assert.ok(s.includes(`"${p}"`), `column ${p}`);
    assert.ok(s.includes('id("table-scroll")') && s.includes("overflow_x_scrollbar"), "x scroll");
    assert.match(s, /id\("table"\)[^\n]*min_w\(\d{3,4}\)/, "the table has a sensible minimum width");
  });
}
