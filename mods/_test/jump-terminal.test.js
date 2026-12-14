// Jump palette: terminals are found by address (T-MXNCFMI98XA). Pure index, rank and target; the dialog's go() is covered in jump-actions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jumpIndex, jumpFilter, jumpTarget, createJumpCache } from "../_lib/jump.js";

const spaces = [{ id: "s1", name: "herdr", tabs: [{ id: "tab1", name: "Work" }] }];
const panes = [{ terminal: "t1y3", tab: "tab1" }, { terminal: "t2aa", tab: "tab1" }];
const terminals = [
  { address: "t1y3", name: "Wrangler" }, { address: "t1y4", agent: "claude-code" }, { address: "t2aa" }, { address: "t9zz", agent: "zsh" },
];
const world = (over = {}) => ({ terminals, panes, spaces, ...over });
const terms = (idx) => idx.filter((x) => x.kind === "terminal");

test("index: one terminal item per live terminal; label = name, else agent, else address", () => {
  const t = terms(jumpIndex(world()));
  assert.deepEqual(t.map((x) => x.label), ["Wrangler", "claude-code", "t2aa", "zsh"]);
  assert.deepEqual(t.map((x) => x.key), ["terminal:t1y3", "terminal:t1y4", "terminal:t2aa", "terminal:t9zz"]);
});

test("index: sub = address · space · tab, plus role and card id for a run member; no pane = address only", () => {
  const runs = [{ id: "R-1", task: "T-5", terminals: [{ address: "t1y3", role: "wrangler" }] }];
  const t = terms(jumpIndex(world({ runs })));
  assert.equal(t[0].sub, "t1y3 · herdr · Work · wrangler · T-5");
  assert.equal(t[2].sub, "t2aa · herdr · Work");
  assert.equal(t[1].sub, "t1y4");
});

test("exact address ranks first, also with spaces around it; a partial address matches by prefix", () => {
  const idx = jumpIndex(world({ tasks: [{ id: "T-1", title: "t1y3 notes", column: "todo" }] }));
  assert.equal(jumpFilter(idx, "t1y3")[0].key, "terminal:t1y3");
  assert.equal(jumpFilter(idx, "  t1y3  ")[0].key, "terminal:t1y3");
  assert.deepEqual(jumpFilter(idx, "t1y").filter((x) => x.kind === "terminal").map((x) => x.key), ["terminal:t1y3", "terminal:t1y4"]);
  assert.ok(!jumpFilter(idx, "t1y").some((x) => x.key === "terminal:t2aa"));
});

const snapOf = (over = {}) => ({ byCard: new Map(), runs: new Map(), projects: new Set(), agentAddrs: new Set(["t1y4"]), alive: new Set(["t1y3", "t1y4", "t2aa", "t9zz"]), panes: new Map([["t1y3", { space: "s1", tab: "tab1" }]]), ...over });
const item = (a) => ({ kind: "terminal", key: `terminal:${a}` });

test("target: a terminal with a pane shows its space and tab, then focuses it (pane.focus, agent.focus for an agent)", () => {
  assert.deepEqual(jumpTarget(item("t1y3"), snapOf()), { type: "focus", command: "pane.focus", terminal: "t1y3", space: "s1", tab: "tab1" });
  const s = snapOf({ panes: new Map([["t1y4", { space: "s1", tab: "tab1" }]]) });
  assert.equal(jumpTarget(item("t1y4"), s).command, "agent.focus");
});

test("target: a terminal without a pane is peeked; one that ended is null", () => {
  assert.deepEqual(jumpTarget(item("t9zz"), snapOf()), { type: "focus", command: "terminal.peek", terminal: "t9zz" });
  assert.equal(jumpTarget(item("t1y3"), snapOf({ alive: new Set() })), null);
});

test("cache: the snapshot carries the panes of each terminal", () => {
  const c = createJumpCache({ read: () => ({ terminals, panes, spaces }) });
  c.refresh();
  assert.deepEqual(c.get().snap.panes.get("t1y3"), { space: "s1", tab: "tab1" });
  assert.equal(jumpTarget(c.get().results.find((x) => x.key === "terminal:t1y3"), c.get().snap).command, "pane.focus");
});

test("label follows the host shapes: pane name, then program.name, then the address", () => {
  const sp = [{ id: "s1", name: "herdr", tabs: [{ id: "tab1", name: "Work" }] }];
  const idx = jumpIndex({
    terminals: [{ address: "t1", program: { name: "zsh" } }, { address: "t2", program: { name: "zsh" } }, { address: "t3" }],
    panes: [{ terminal: "t1", tab: "tab1", name: "Build" }, { terminal: "t2", tab: "tab1", name: null }],
    spaces: sp,
  });
  assert.deepEqual(terms(idx).map((x) => x.label), ["Build", "zsh", "t3"]);
});
