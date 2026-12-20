// FP4 Squads page (T-MXTPTG5M3YS): the Squads | Agents switch with counts, the squad and agent rows, the empty states. Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSquadsPage, TABS, nextTab, tabLabel, newLabel, EMPTY_TEXT } from "./squadspage.js";

const A = (id, o = {}) => ({ id, name: id.toUpperCase(), command: `claude --model ${id}`, soul: "", instructions: "", version: 1, ...o });
const CFG = {
  agents: [A("cto", { name: "CTO", soul: "wrangler", instructions: "x", version: 3 }), A("qa", { name: "QA" }), A("scout", { name: "Scout" })],
  squads: [
    { id: "eng", name: "Engineering", leader: "cto", version: 4, members: [{ agent: "qa", role: "QA" }, { agent: "scout", role: "Scout" }] },
    { id: "solo", name: "Solo", leader: "ghost", version: 1, members: [] },
  ],
};

test("tabs: Squads · N and Agents · M, in the artboard's order; a click on the other one moves there", () => {
  const p = buildSquadsPage(CFG, { tab: "squads" });
  assert.deepEqual(p.tabs.map((t) => [t.id, t.text, t.on]), [["squads", "Squads · 2", true], ["agents", "Agents · 3", false]]);
  assert.deepEqual(buildSquadsPage(CFG, { tab: "agents" }).tabs.map((t) => t.on), [false, true]);
  assert.deepEqual(TABS, ["squads", "agents"]);
  assert.equal(nextTab("squads"), "agents");
  assert.equal(nextTab("agents"), "squads");
  assert.equal(nextTab("zzz"), "squads");
  assert.equal(tabLabel("agents", 24), "Agents · 24");
});

test("the add button follows the tab", () => {
  assert.equal(newLabel("squads"), "+ New squad");
  assert.equal(newLabel("agents"), "+ New agent");
  assert.equal(buildSquadsPage(CFG, { tab: "agents" }).newLabel, "+ New agent");
});

test("squad rows: name, leader's name (the id when the agent is gone), members count, the member names, version", () => {
  const rows = buildSquadsPage(CFG, { tab: "squads" }).rows;
  assert.deepEqual(rows.map((r) => [r.id, r.name, r.leader, r.members, r.version]), [["eng", "Engineering", "CTO", 2, 4], ["solo", "Solo", "ghost", 0, 1]]);
  assert.equal(rows[0].detail, "CTO + QA + Scout");
});

test("agent rows: name, command, soul, instructions mark, env count, version", () => {
  const rows = buildSquadsPage(CFG, { tab: "agents", envs: { cto: 2 } }).rows;
  assert.deepEqual(rows.map((r) => [r.id, r.name, r.command, r.soul, r.env, r.version]), [["cto", "CTO", "claude --model cto", "wrangler", 2, 3], ["qa", "QA", "claude --model qa", "", 0, 1], ["scout", "Scout", "claude --model scout", "", 0, 1]]);
  assert.equal(rows[0].detail, "soul wrangler · claude --model cto · instructions · 2 env");
  assert.equal(rows[1].detail, "claude --model qa");
});

test("empty states per tab", () => {
  const empty = { agents: [], squads: [] };
  assert.equal(buildSquadsPage(empty, { tab: "squads" }).empty, "squads");
  assert.equal(buildSquadsPage(empty, { tab: "agents" }).empty, "agents");
  assert.equal(buildSquadsPage(CFG, { tab: "squads" }).empty, null);
  assert.match(EMPTY_TEXT.squads, /New squad/);
  assert.match(EMPTY_TEXT.agents, /New agent/);
});

test("an unknown tab reads as squads", () => {
  assert.equal(buildSquadsPage(CFG, { tab: "nonsense" }).tab, "squads");
});
