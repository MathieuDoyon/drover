// FP4 (T-MXTPTG5M3YS): the Projects page queue switch goes through setProjectQueue, the same path as `drover queue on|off`.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const P1 = { id: "P-1", name: "App", repos: [{ path: "/r/app", default: true }], folders: [], branch: "main" };
const P2 = { id: "P-2", name: "Other", repos: [{ path: "/r/other", default: true }], folders: [], branch: "main", queue: true };
const drv = (address, project) => ({ id: "D" + address, task: null, project, started: 1, terminals: [{ address, agent: "drover" }] });
const wake = (id, target, text, enabled) => ({ id, target, text, enabled, status: "scheduled", due: 1, created: 1 });
let host;
const setup = () => {
  host = globalThis.__host = { appHome: "/app", home: "/h/u", props: {}, notified: [], terminals: [{ address: "t5" }, { address: "t6" }], spaces: [], focused: null,
    state: { "drover.projects": [P1, P2], "drover.runs": [drv("t5", "P-1"), drv("t6", "P-2")], "drover.wakeups": [wake("W-1", "t5", "Queue", false), wake("W-2", "t6", "Queue", true), wake("W-3", "t5", "Check CI", false)] },
    readTextFile: async () => null, run: async () => {}, exec: async () => ({ code: 0, stdout: "" }) };
};
const { setProjectQueue, loadProjects, loadWakes } = await import("../_lib/io.js");
const enabled = () => Object.fromEntries(loadWakes().map((w) => [w.id, w.enabled]));
beforeEach(setup);

test("on: the project's flag is saved and only its Drover's Queue wakeup is enabled", async () => {
  const r = await setProjectQueue("P-1", true);
  assert.deepEqual([r.error, r.drover, r.noWake], [undefined, "t5", false]);
  assert.equal(loadProjects().find((p) => p.id === "P-1").queue, true);
  assert.deepEqual(enabled(), { "W-1": true, "W-2": true, "W-3": false });
});
test("off: the flag key is gone and the Queue wakeup is paused; another project's switch is untouched", async () => {
  await setProjectQueue("P-2", false);
  assert.ok(!("queue" in loadProjects().find((p) => p.id === "P-2")));
  assert.deepEqual(enabled(), { "W-1": false, "W-2": false, "W-3": false });
  assert.equal(loadProjects().find((p) => p.id === "P-1").queue, undefined);
});
test("on, off, on again: one wakeup each, the state follows every click", async () => {
  for (const on of [true, false, true]) { await setProjectQueue("P-1", on); assert.equal(loadProjects().find((p) => p.id === "P-1").queue === true, on); assert.equal(enabled()["W-1"], on); }
  assert.equal(loadWakes().length, 3);
});
test("an unknown project is an error and writes nothing", async () => {
  const before = JSON.stringify(host.state);
  const r = await setProjectQueue("P-NONE", true);
  assert.match(r.error, /P-NONE/);
  assert.equal(JSON.stringify(host.state), before);
});
