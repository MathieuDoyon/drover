// A squad start opens its tabs and spaces in the background: the focused tab stays the same.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const CFG = { agents: [
  { id: "lead", name: "Lead", command: "claude", soul: "", instructions: "" },
  { id: "w1", name: "W1", command: "claude", soul: "", instructions: "" },
], squads: [{ id: "s1", name: "Crew", version: 1, leader: "lead", members: [{ agent: "w1", role: "Wrangler" }] }] };
let calls;
beforeEach(() => {
  calls = [];
  let n = 0;
  globalThis.__host = { appHome: "/tmp/none", props: {}, notified: [], closeCalls: [], terminals: [], focused: { space: "sp1", cwd: "/tmp/repo" }, state: { "drover.agents": CFG } };
  globalThis.__host.exec = async (cmd, args) => {
    if (cmd === "git" && args[0] === "rev-parse") return { code: 0, stdout: "/tmp/repo\n" };
    if (cmd !== "herdr-app") return { code: 0, stdout: "" };
    calls.push(args.slice(1));
    return { code: 0, stdout: JSON.stringify({ terminal: `t${++n}` }) };
  };
});
const { launch, startFromSquads } = await import("../_lib/io.js");

const task = { id: "T-1", title: "Card" };
for (const [name, t, o, first] of [["a tab-only launch", null, {}, "tab.new"], ["a worktree launch (a tab of the focused parent space)", task, { worktree: true }, "tab.new"]]) test(`${name} passes --focus false to every tab.new and space.new`, async () => {
  const run = await launch(t, { kind: "squad", id: "s1" }, o);
  assert.equal(run.error, undefined);
  const opens = calls.filter(([op]) => op === "tab.new" || op === "space.new");
  assert.ok(opens.length >= 2);
  assert.equal(opens[0][0], first);
  for (const args of opens) {
    const i = args.indexOf("--focus");
    assert.ok(i >= 0 && args[i + 1] === "false", `${args[0]} has --focus false`);
  }
});

const opens = () => calls.filter(([op]) => op === "tab.new" || op === "space.new");
for (const [name, t, o] of [["a tab-only launch", null, {}], ["a worktree launch", task, { worktree: true }]]) test(`${name} with focus: true (the person's click) leaves Herdr's default focus-follow`, async () => {
  const run = await launch(t, { kind: "squad", id: "s1" }, { ...o, focus: true });
  assert.equal(run.error, undefined);
  assert.ok(opens().length >= 2);
  for (const args of opens()) assert.equal(args.includes("--focus"), false, `${args[0]} has no --focus`);
});

test("Squads Start (a UI click) focuses the new tab", async () => {
  await startFromSquads("squad", "s1", null);
  assert.ok(opens().length >= 2);
  for (const args of opens()) assert.equal(args.includes("--focus"), false);
});
