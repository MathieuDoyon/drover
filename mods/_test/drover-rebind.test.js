// #157: a resumed Drover (new address, same session) keeps its run, its squads' reportTo and its wakeups.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const SID = "11111111-2222-3333-4444-555555555555";
let host, asked;
beforeEach(() => {
  asked = [];
  host = globalThis.__host = { appHome: "/tmp/none", props: {}, notified: [], terminals: [{ address: "t1yt" }, { address: "t9" }],
    panes: [{ terminal: "t1yt", tab: "tab1" }], spaces: [{ id: "s1", name: "herdr", tabs: [{ id: "tab1" }] }], focused: { space: "s1" },
    state: {
      "drover.runs": [
        { id: "R-d", started: 1, terminals: [{ address: "t1y6", agent: "drover", name: "Drover", session: SID, started: 1 }] },
        { id: "R-s", started: 2, reportTo: "t1y6", terminals: [{ address: "t9", agent: "wrangler", started: 2 }] }],
      "drover.wakeups": [{ id: "W-1", target: "t1y6" }] },
    hc: async (args) => { asked.push(args); return { code: 0, stdout: JSON.stringify({ terminals: host.labelled ?? [{ address: "t1yt" }] }) }; } };
});
const { observeEnded, droverList } = await import("../_lib/io.js");
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);

test("resumed Drover: run, reportTo and wake target follow the new address, and the picker lists it", async () => {
  assert.deepEqual(droverList(), []);
  observeEnded();
  await until(() => host.state["drover.wakeups"][0].target === "t1yt", "wake target rebound");
  assert.equal(host.state["drover.runs"][0].terminals[0].address, "t1yt");
  assert.equal(host.state["drover.runs"][0].ended, undefined);
  assert.equal(host.state["drover.runs"][1].reportTo, "t1yt");
  assert.deepEqual(droverList().map((c) => c.address), ["t1yt"]);
  assert.deepEqual(asked[0], ["ls", "--label", `revive.session=${SID}`, "--json"]);
});

test("a label match that is another run's terminal rebinds nothing", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1y7"; // a fresh stale address: lookups are throttled for each address
  host.labelled = [{ address: "t9" }];
  observeEnded();
  await until(() => asked.length === 1, "the label was looked up");
  await new Promise((r) => setImmediate(r));
  assert.equal(host.state["drover.runs"][0].terminals[0].address, "t1y7");
  assert.equal(host.state["drover.wakeups"][0].target, "t1y6");
});

test("five newer dead Drovers do not starve an older resumed one across ticks", async () => {
  const dead = (n) => ({ id: "R-dead" + n, started: 100 + n, terminals: [{ address: "tdead" + n, agent: "drover", session: SID, started: 1 }] });
  host.state["drover.runs"] = [...[1, 2, 3, 4, 5].map(dead),
    { id: "R-old", started: 1, terminals: [{ address: "told", agent: "drover", session: SID, started: 1 }] }];
  host.state["drover.wakeups"] = [{ id: "W-9", target: "told" }];
  host.hc = async (args) => { asked.push(args); return { code: 0, stdout: JSON.stringify({ terminals: asked.length > 5 ? [{ address: "t1yt" }] : [] }) }; };
  const realNow = Date.now; let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 3 && host.state["drover.wakeups"][0].target === "told"; i++) {
      observeEnded();
      await until(() => asked.length >= Math.min(5 * (i + 1), 6), "lookups made");
      await new Promise((r) => setImmediate(r));
      t += 31000;
    }
  } finally { Date.now = realNow; }
  await until(() => host.state["drover.wakeups"][0].target === "t1yt", "the older Drover rebound");
});

test("two live terminals carrying the session rebind nothing (ambiguous)", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1y8"; // a fresh stale address: lookups are throttled for each address
  host.terminals = [{ address: "t1yt" }, { address: "t1yu" }, { address: "t9" }];
  host.labelled = [{ address: "t1yt" }, { address: "t1yu" }];
  observeEnded();
  await until(() => asked.length === 1, "the label was looked up");
  await new Promise((r) => setImmediate(r));
  assert.equal(host.state["drover.runs"][0].terminals[0].address, "t1y8");
  assert.equal(host.state["drover.wakeups"][0].target, "t1y6");
});
