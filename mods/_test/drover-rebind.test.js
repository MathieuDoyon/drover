// #157: a resumed Drover (new address, same session) keeps its run, its squads' reportTo and its wakeups.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const SID = "11111111-2222-3333-4444-555555555555";
let host, asked;
const ok = (labels) => ({ code: 0, stdout: JSON.stringify({ labels }) });
beforeEach(() => {
  asked = [];
  host = globalThis.__host = { appHome: "/tmp/none", props: {}, notified: [], terminals: [{ address: "t1yt" }, { address: "t9" }],
    panes: [{ terminal: "t1yt", tab: "tab1" }], spaces: [{ id: "s1", name: "herdr", tabs: [{ id: "tab1" }] }], focused: { space: "s1" },
    state: {
      "drover.runs": [
        { id: "R-d", started: 1, terminals: [{ address: "t1y6", agent: "drover", name: "Drover", session: SID, started: 1 }] },
        { id: "R-s", started: 2, reportTo: "t1y6", terminals: [{ address: "t9", agent: "wrangler", started: 2 }] }],
      "drover.wakeups": [{ id: "W-1", target: "t1y6" }] },
    getAnswer: () => ok({ "drover.session": SID }),
    hc: async (args) => { asked.push(args); if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ address: args[1], labels: host.recordOf?.[args[1]] ?? {} }) }; return { code: 0, stdout: JSON.stringify({ terminals: host.labelled ?? [{ address: "t1yt" }] }) }; } };
});
const { observeEnded, droverList } = await import("../_lib/io.js");
const { SESSION_LABEL, REVIVE_SESSION_LABEL } = await import("../_lib/inbox.js");
const { until } = await import(new URL("./stubs/until.js", import.meta.url).href);

test("resumed Drover: run, reportTo and wake target follow the new address, and the picker lists it", async () => {
  assert.deepEqual(droverList(), []);
  observeEnded();
  await until(() => host.state["drover.wakeups"][0].target === "t1yt", "wake target rebound");
  assert.equal(host.state["drover.runs"][0].terminals[0].address, "t1yt");
  assert.equal(host.state["drover.runs"][0].ended, undefined);
  assert.equal(host.state["drover.runs"][1].reportTo, "t1yt");
  assert.deepEqual(droverList().map((c) => c.address), ["t1yt"]);
  assert.deepEqual(asked[0], ["ls", "--label", `${SESSION_LABEL}=${SID}`, "--json"]);
  assert.equal(asked.filter((a) => a[0] === "ls").length, 1, "a usable match on the new label needs no fallback");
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
  // Each dead Drover costs two lookups (drover.session, then the revive.session fallback), so a tick makes 10 calls.
  const dead = (n) => ({ id: "R-dead" + n, started: 100 + n, terminals: [{ address: "tdead" + n, agent: "drover", session: SID, started: 1 }] });
  host.state["drover.runs"] = [...[1, 2, 3, 4, 5].map(dead),
    { id: "R-old", started: 1, terminals: [{ address: "told", agent: "drover", session: SID, started: 1 }] }];
  host.state["drover.wakeups"] = [{ id: "W-9", target: "told" }];
  host.hc = async (args) => { asked.push(args); if (args[0] === "get") return ok({}); return { code: 0, stdout: JSON.stringify({ terminals: asked.length > 10 ? [{ address: "t1yt" }] : [] }) }; };
  const realNow = Date.now; let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 3 && host.state["drover.wakeups"][0].target === "told"; i++) {
      observeEnded();
      await until(() => asked.length >= Math.min(10 * (i + 1), 12), "lookups made");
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

// The lookup answers per label: { [label]: [terminals] } (a label without an entry finds none).
const byLabel = (map) => async (args) => { asked.push(args); if (args[0] === "get") return host.getAnswer(args[1]); const k = args[2].split("=")[0]; return { code: 0, stdout: JSON.stringify({ terminals: map[k] ?? [] }) }; };
const rebound = () => host.state["drover.runs"][0].terminals[0].address;

test("found by the old label alone (a Revive-written record): falls back and rebinds", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yb1"; // a fresh stale address: lookups are throttled for each address
  host.hc = byLabel({ [REVIVE_SESSION_LABEL]: [{ address: "t1yt" }] });
  observeEnded();
  await until(() => rebound() === "t1yt", "rebound through the revive.session fallback");
  assert.deepEqual(asked.map((a) => a[2]), [`${SESSION_LABEL}=${SID}`, `${REVIVE_SESSION_LABEL}=${SID}`]);
  assert.equal(host.state["drover.runs"][1].reportTo, "t1y6", "this test moved only the run terminal");
});

test("the new label only on a dead terminal, the live one under the old label: the fallback finds the live one", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yb2"; // a fresh stale address: lookups are throttled for each address
  host.hc = byLabel({ [SESSION_LABEL]: [{ address: "tfinished" }], [REVIVE_SESSION_LABEL]: [{ address: "t1yt" }] }); // tfinished is not alive
  observeEnded();
  await until(() => rebound() === "t1yt", "rebound through the fallback after the alive filter");
  assert.equal(asked.length, 2);
});

test("two live terminals on the new label are ambiguous: nothing changes and the old label is not asked", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yb3"; // a fresh stale address: lookups are throttled for each address
  host.terminals = [{ address: "t1yt" }, { address: "t1yu" }, { address: "t9" }];
  host.getAnswer = () => ok({ "drover.session": SID }); // both candidates read fine and stay usable: truly ambiguous
  host.hc = byLabel({ [SESSION_LABEL]: [{ address: "t1yt" }, { address: "t1yu" }], [REVIVE_SESSION_LABEL]: [{ address: "t1yt" }] });
  observeEnded();
  await until(() => asked.length >= 1, "the new label was looked up");
  await new Promise((r) => setImmediate(r));
  assert.equal(asked.filter((a) => a[0] === "ls").length, 1, "no fallback after an ambiguous match");
  assert.equal(rebound(), "t1yb3");
  assert.equal(host.state["drover.wakeups"][0].target, "t1y6");
});

test("a failed lookup on the new label falls back to the old label", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yb4"; // a fresh stale address: lookups are throttled for each address
  host.hc = async (args) => { asked.push(args); return args[2].startsWith(SESSION_LABEL) ? { code: 1, stdout: "" } : { code: 0, stdout: JSON.stringify({ terminals: [{ address: "t1yt" }] }) }; };
  observeEnded();
  await until(() => rebound() === "t1yt", "rebound after the first lookup failed");
});

// hc ls returns no labels: a drover.session candidate is checked through hc get. A label set that holds a Revive record of ANOTHER session means the terminal was reused.
const OTHER = "99999999-8888-7777-6666-555555555555";
const reused = { "drover.session": SID, "revive.agent": "claude", "revive.session": OTHER };
const twoTerminals = () => { host.terminals = [{ address: "t1yt" }, { address: "t1yx" }, { address: "t9" }]; };

test("a reused terminal (drover.session=A, a Revive record of session B) is never taken; the live one under revive.session=A is", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yd21"; // a fresh stale address: lookups are throttled for each address
  twoTerminals();
  host.getAnswer = (a) => ok(a === "t1yx" ? reused : { "revive.agent": "claude", "revive.session": SID });
  host.hc = byLabel({ [SESSION_LABEL]: [{ address: "t1yx" }], [REVIVE_SESSION_LABEL]: [{ address: "t1yt" }] });
  observeEnded();
  await until(() => rebound() === "t1yt", "rebound to the live session, not the reused terminal");
});

test("the same reused terminal and no other candidate: nothing changes", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yd22"; // a fresh stale address: lookups are throttled for each address
  twoTerminals();
  host.getAnswer = () => ok(reused);
  host.hc = byLabel({ [SESSION_LABEL]: [{ address: "t1yx" }] });
  observeEnded();
  await until(() => asked.filter((a) => a[0] === "ls").length === 2, "both labels were looked up");
  await new Promise((r) => setImmediate(r));
  assert.equal(rebound().startsWith("t1yd"), true);
  assert.equal(host.state["drover.wakeups"][0].target, "t1y6");
});

test("drover.session=A with an old revive.session=B and no revive.agent is no Revive record: still rebinds", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yd23"; // a fresh stale address: lookups are throttled for each address
  host.getAnswer = () => ok({ "drover.session": SID, "revive.session": OTHER });
  host.hc = byLabel({ [SESSION_LABEL]: [{ address: "t1yt" }] });
  observeEnded();
  await until(() => rebound() === "t1yt", "rebound");
});

test("a Revive record of the same session on the new label is usable", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yd24"; // a fresh stale address: lookups are throttled for each address
  host.getAnswer = () => ok({ "drover.session": SID, "revive.agent": "claude", "revive.session": SID });
  host.hc = byLabel({ [SESSION_LABEL]: [{ address: "t1yt" }] });
  observeEnded();
  await until(() => rebound() === "t1yt", "rebound");
});

test("hc get fails or cannot be parsed: nothing changes for that Drover and the old label is not asked", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yd25"; // a fresh stale address: lookups are throttled for each address
  let n = 0;
  for (const bad of [{ code: 1, stdout: "" }, { code: 0, stdout: "not json" }, { code: 0, stdout: "{}" }]) {
    asked.length = 0;
    host.state["drover.runs"][0].terminals[0].address = "t1ye" + (++n); // a fresh stale address: lookups are throttled for each address
    host.getAnswer = () => bad;
    host.hc = byLabel({ [SESSION_LABEL]: [{ address: "t1yt" }], [REVIVE_SESSION_LABEL]: [{ address: "t1yt" }] });
    observeEnded();
    await until(() => asked.some((a) => a[0] === "get"), "the labels were read");
    await new Promise((r) => setImmediate(r));
    assert.equal(asked.filter((a) => a[0] === "ls").length, 1, "no fallback after an unreadable record");
    assert.notEqual(rebound(), "t1yt");
    assert.equal(host.state["drover.wakeups"][0].target, "t1y6");
  }
});

test("a run takes ownership of the candidate while the lookup is pending: nothing changes", async () => {
  host.state["drover.runs"][0].terminals[0].address = "t1yd99"; // a fresh stale address: lookups are throttled for each address
  let release;
  host.hc = async (args) => {
    asked.push(args);
    if (args[0] === "get") { await new Promise((r) => { release = r; }); return ok({ "drover.session": SID }); } // the last await before the write
    return { code: 0, stdout: JSON.stringify({ terminals: [{ address: "t1yt" }] }) };
  };
  observeEnded();
  await until(() => release, "the candidate check is pending");
  host.state["drover.runs"] = [...host.state["drover.runs"], { id: "R-new", started: 9, terminals: [{ address: "t1yt", agent: "wrangler", started: 9 }] }];
  release();
  await until(() => asked.filter((a) => a[0] === "ls").length === 1, "the lookup finished");
  await new Promise((r) => setImmediate(r));
  assert.equal(rebound().startsWith("t1yd"), true);
  assert.equal(host.state["drover.wakeups"][0].target, "t1y6");
});
