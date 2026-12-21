// T-MXXLAJ9E244: the one shared resolver for the herd's Main coordinator and the identity checks built on it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveCoordinator, droverOf, droverTerminal, droverChoices, startGuard } from "./runs.js";

const agent = (id, extra = {}) => ({ id, name: id === "drover" ? "Drover" : id.toUpperCase(), command: "claude", instructions: "", version: 1, ...extra });
const run = (id, started, project, ...terminals) => ({ id, started, project, terminals: terminals.map(([address, agent, name]) => ({ address, agent, name })) });

test("resolveCoordinator: explicit coordinator wins over the legacy drover fallback", () => {
  const r = resolveCoordinator({ agents: [agent("drover"), agent("boss", { name: "Boss", coordinator: true })], squads: [] });
  assert.deepEqual([r.id, r.name, r.explicit, r.fallback], ["boss", "Boss", true, false]);
});

test("resolveCoordinator: an unmarked drover is the compatibility fallback; no drover and no marker means none", () => {
  const legacy = resolveCoordinator({ agents: [agent("drover"), agent("boss")], squads: [] });
  assert.deepEqual([legacy.id, legacy.name, legacy.explicit, legacy.fallback], ["drover", "Drover", false, true]);
  const none = resolveCoordinator({ agents: [agent("boss")], squads: [] });
  assert.equal(none.id, null);
  assert.match(none.reason, /no main coordinator/i);
});

test("resolveCoordinator: corrupt multiples and non-boolean markers resolve to none with a clear reason", () => {
  const many = resolveCoordinator({ agents: [agent("a", { coordinator: true }), agent("b", { coordinator: true }), agent("drover")], squads: [] });
  assert.equal(many.id, null);
  assert.match(many.reason, /more than one|multiple/i);
  assert.deepEqual(many.multiple, ["a", "b"]);
  const bad = resolveCoordinator({ agents: [agent("a", { coordinator: "true" }), agent("drover")], squads: [] });
  assert.equal(bad.id, null);
  assert.match(bad.reason, /coordinator/i);
});

test("coordinator identity helpers follow the terminal's frozen launch-time marker, not the current designation", () => {
  const runs = [
    { id: "R-boss", started: 9, project: "P-1", terminals: [{ address: "tb", agent: "boss", name: "Boss", coordinator: true }] },
    { id: "R-old", started: 1, project: "P-1", terminals: [{ address: "td", agent: "drover", name: "Drover", coordinator: false }] },
  ];
  const alive = new Set(["tb", "td"]);
  assert.equal(droverOf(runs, "P-1", alive, "boss"), "tb");
  assert.equal(droverOf(runs, "P-1", alive, { id: "boss" }), "tb");
  assert.equal(droverOf(runs, "P-1", alive, null), "tb", "a frozen coordinator stays itself even after the herd is unmarked");
  assert.equal(droverTerminal(runs, ["tb"], "boss"), "tb");
  assert.deepEqual(droverChoices(runs, ["tb"], undefined, "boss").map((c) => [c.address, c.name]), [["tb", "Boss"]]);
});

test("legacy records without the frozen field: only agent id drover is a coordinator", () => {
  const runs = [run("R-legacy", 1, "P-1", ["td", "drover", "Drover"], ["tb", "boss", "Boss"])];
  assert.equal(droverOf(runs, "P-1", new Set(["td", "tb"]), { id: "boss" }), "td");
});

test("startGuard: the custom coordinator may bind a project and duplicate errors use its display name", () => {
  const projects = [{ id: "P-1", name: "App", repos: [{ path: "/r" }] }];
  const base = { tasks: [], runs: [], projects, binding: {}, alive: new Set(), live: new Map(), coordinator: { id: "boss", name: "Boss" } };
  assert.equal(startGuard(base, { runner: "boss", project: "P-1" }).ok, true);
  assert.match(startGuard(base, { runner: "helper", project: "P-1" }).error, /--project is only for Boss/);
  const live = { ...base, runs: [{ id: "R-boss", started: 1, project: "P-1", terminals: [{ address: "tb", agent: "boss", name: "Boss", coordinator: true }] }], alive: new Set(["tb"]) };
  assert.match(startGuard(live, { runner: "boss", project: "P-1" }).error, /project App already has Boss tb/);
});

test("switching designation while the old project coordinator is live: the frozen terminal identity still blocks a second coordinator", () => {
  const projects = [{ id: "P-1", name: "App", repos: [{ path: "/r" }] }];
  const runs = [{ id: "R-old", started: 1, project: "P-1", terminals: [{ address: "td", agent: "drover", name: "Drover", coordinator: true }] }];
  const alive = new Set(["td"]);
  const boss = { id: "boss", name: "Boss", explicit: true };
  assert.equal(droverOf(runs, "P-1", alive, boss), "td", "the live Drover keeps its launch-time coordinator identity after Boss is marked");
  const guard = startGuard({ tasks: [], runs, projects, binding: {}, alive, live: new Map(), coordinator: boss }, { runner: "boss", project: "P-1" });
  assert.match(guard.error ?? "", /already has .*td/, "Boss must not become a second coordinator of the same project");
});
