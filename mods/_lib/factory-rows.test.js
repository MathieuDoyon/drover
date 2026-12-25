import { test } from "node:test";
import assert from "node:assert/strict";
import { factoryTree } from "./factory-export.js";
import { soulHash } from "./herd-export.js";
import { importView, confirmImport, compare, setAllUpdates } from "./factory-view.js";

// T-MY0X5FGK5CQ: Review import is one row per agent. The row model, its ticks, what comes along, and the footer.
const C1 = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const URL1 = "https://github.com/acme/factory/tree/main/factory";
const HERD = "# Shared rules\nBe kind.\n";
const soulOf = (id, v = "factory") => `# Soul: ${id}\n${v} text for ${id}.\n`;

const agent = (id, extra = {}) => ({ id, name: id.toUpperCase(), soul: id, command: `claude --model ${id}`, version: 1, ...extra });
const squad = (id, leader, members) => ({ id, name: id.toUpperCase(), leader, members: members.map((m) => ({ agent: m, role: "" })), version: 1 });

// The owner's repro in small: wrangler exists without its soul file, wrangler-2 is new and shares it, others differ or are fine.
const factoryAgents = () => [agent("alpha"), agent("beta"), agent("gamma"), agent("wrangler"), agent("wrangler-2", { soul: "wrangler" }), agent("delta")];
const factorySouls = (over = {}) => ({ alpha: soulOf("alpha"), beta: soulOf("beta"), gamma: soulOf("gamma"), wrangler: soulOf("wrangler"), delta: soulOf("delta"), _herd: HERD, ...over });
const tree = (agents = factoryAgents(), squads = [], souls = factorySouls()) => {
  const r = factoryTree({ agents, squads }, { souls, name: "F" });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.files;
};
const snap = (files, over = {}) => ({ files, commit: C1, url: URL1, fetchedAt: 1, stale: false, error: null, ...over });
const local = (id, extra = {}) => ({ ...agent(id), instructions: "", ...extra });

// Local state: alpha missing its file; beta missing its file AND a different command; gamma has an edited file and an env;
// wrangler missing its file; delta identical (file equal). No wrangler-2, no _herd file.
const localCfg = () => ({
  agents: [local("alpha"), local("beta", { command: "claude --model mine" }), local("gamma", { instructions: "my extra", envLog: ["2026-12-01 set API_KEY"], command: "claude --model old" }), local("wrangler"), local("delta")],
  squads: [],
});
const texts = (over = {}) => ({ gamma: "# Soul: gamma\nMY EDITED gamma.\n", delta: soulOf("delta"), ...over });
const ctxOf = (over = {}) => {
  const localSoulTexts = over.localSoulTexts ?? texts();
  return {
    envIds: new Set(), home: "/home/me", supported: 1,
    localSoulTexts,
    localSouls: Object.fromEntries(Object.entries(localSoulTexts).filter(([k]) => k !== "_herd").map(([k, t]) => [k, soulHash(t, localSoulTexts._herd ?? "")])),
    ...over,
  };
};
const view = (picks = {}, cfg = localCfg(), s = snap(tree()), ctx = ctxOf()) => importView(cfg, s, ctx, picks);
const row = (v, key) => v.rows.find((r) => r.key === key);
const part = (r, id) => r.parts.find((p) => p.id === id);

test("one row per agent: states in plain words, no soul rows, _herd is Shared rules and never an agent", () => {
  const v = view();
  assert.deepEqual(v.rows.map((r) => r.kind).filter((k, i, a) => a.indexOf(k) === i).sort(), ["agent", "rules"]);
  assert.equal(v.rows.some((r) => r.key.startsWith("soul:")), false);
  assert.equal(v.rows.some((r) => r.kind === "agent" && r.id === "_herd"), false);
  const rules = row(v, "rules:_herd");
  assert.equal(rules.label, "Shared rules");
  assert.match(rules.note, /every agent/i);
  assert.equal(rules.state, "instructions-missing");
  assert.equal(row(v, "agent:wrangler-2").state, "new");
  assert.equal(row(v, "agent:alpha").state, "instructions-missing");
  assert.equal(row(v, "agent:gamma").state, "update");
  assert.deepEqual(row(v, "agent:gamma").changes, ["command", "instructions"]);
  assert.equal(row(v, "agent:delta"), undefined, "up to date rows collapse");
  assert.equal(v.upToDate.agents.includes("delta"), true);
  assert.match(v.upToDate.line, /1 agent/);
  assert.equal(row(v, "agent:alpha").stateLabel, "Instructions missing");
  assert.equal(row(v, "agent:wrangler-2").stateLabel, "New agent");
  assert.equal(row(v, "agent:gamma").stateLabel, "Update available");
});

test("default ticks: missing instructions, shared rules and new agents are ticked; changes to what you own are not", () => {
  const v = view();
  assert.equal(part(row(v, "agent:alpha"), "restore").checked, true);
  assert.equal(part(row(v, "rules:_herd"), "restore").checked, true);
  assert.equal(part(row(v, "agent:wrangler-2"), "add").checked, true);
  assert.equal(part(row(v, "agent:gamma"), "update").checked, false);
  assert.equal(part(row(v, "agent:beta"), "update").checked, false);
});

test("missing instructions AND a command change: two separate choices; a repair never forces a command change", () => {
  const beta = row(view(), "agent:beta");
  assert.equal(beta.state, "instructions-missing");
  assert.deepEqual(beta.parts.map((p) => [p.id, p.checked]), [["restore", true], ["update", false]]);
  assert.deepEqual(beta.changes, ["command"]);
  const cfg = localCfg();
  const s = snap(tree()), ctx = ctxOf();
  const v = importView(cfg, s, ctx, {});
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.error, undefined);
  assert.equal(r.config.agents.find((a) => a.id === "beta").command, "claude --model mine", "command untouched");
  const w = r.souls.find((x) => x.name === "beta");
  assert.deepEqual(w, { name: "beta", text: soulOf("beta") }, "create-only, no replace");
});

test("the reproduced dead end: skipping the instructions of wrangler no longer holds wrangler-2 or disables the button", () => {
  const cfg = localCfg(), s = snap(tree()), ctx = ctxOf();
  const v = importView(cfg, s, ctx, { "agent:wrangler": { restore: false } });
  assert.equal(v.canImport, true);
  assert.equal(v.footer.reason, "");
  const w2 = row(v, "agent:wrangler-2");
  assert.deepEqual(w2.acks ?? [], []);
  assert.match(part(row(v, "agent:wrangler"), "restore").coveredBy.join(","), /wrangler-2/);
  assert.match(row(v, "agent:wrangler").comesAlong.join(" "), /wrangler-2/);
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.error, undefined);
  assert.equal(r.souls.filter((x) => x.name === "wrangler").length, 1, "one write for the shared file");
  assert.equal(r.config.agents.some((a) => a.id === "wrangler-2" && a.soul === "wrangler"), true);
  // the old pick key is ignored, never a hidden hold
  const legacy = importView(cfg, s, ctx, { "soul:wrangler": { action: "skip" } });
  assert.equal(legacy.canImport, true);
});

test("a soul shared by two agents is written once; unticking one row neither undoes nor duplicates the other", () => {
  const cfg = localCfg(), s = snap(tree()), ctx = ctxOf();
  for (const picks of [{}, { "agent:wrangler": { restore: false } }, { "agent:wrangler-2": { add: false } }]) {
    const v = importView(cfg, s, ctx, picks);
    const r = confirmImport(v, cfg, s, ctx);
    assert.equal(r.souls.filter((x) => x.name === "wrangler").length, 1, "one write, whichever row brings the file");
  }
  const both = importView(cfg, s, ctx, { "agent:wrangler": { restore: false }, "agent:wrangler-2": { add: false } });
  assert.equal(confirmImport(both, cfg, s, ctx).souls.some((x) => x.name === "wrangler"), false);
  assert.equal(both.canImport, true);
});

test("update replaces command AND instructions; Extra instructions and env stay; the write names the previewed text", () => {
  const cfg = localCfg(), s = snap(tree()), ctx = ctxOf({ envIds: new Set(["gamma"]) });
  const held = importView(cfg, s, ctx, { "agent:gamma": { update: true } });
  assert.equal(held.canImport, false);
  assert.match(held.footer.reason, /gamma/i, "the reason names the row");
  assert.equal(row(held, "agent:gamma").acks.find((a) => a.kind === "env").checked, false, "the acknowledgement is visible in its row");
  const v = importView(cfg, s, ctx, { "agent:gamma": { update: true, ackEnv: true } });
  assert.equal(v.canImport, true);
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.error, undefined);
  const g = r.config.agents.find((a) => a.id === "gamma");
  assert.equal(g.command, "claude --model gamma");
  assert.equal(g.instructions, "my extra");
  assert.deepEqual(g.envLog, ["2026-12-01 set API_KEY"]);
  assert.deepEqual(r.souls.find((x) => x.name === "gamma"), { name: "gamma", text: soulOf("gamma"), replace: true, expected: "# Soul: gamma\nMY EDITED gamma.\n" });
  assert.match(row(v, "agent:gamma").warning, /edits/i);
});

test("update warns about lost edits and names the other local agents that use the same instructions file", () => {
  const cfg = localCfg();
  cfg.agents.push(local("gamma-twin", { soul: "gamma" }));
  const files = tree([...factoryAgents(), agent("gamma-twin", { soul: "gamma" })]);
  const v = view({}, cfg, snap(files));
  const g = row(v, "agent:gamma");
  assert.deepEqual(g.sharedWith, ["gamma-twin"]);
  assert.match(g.warning, /gamma-twin/);
  const twin = row(v, "agent:gamma-twin");
  assert.equal(twin.state, "update");
  const v2 = view({ "agent:gamma": { update: true } }, cfg, snap(files));
  assert.equal(confirmImport(v2, cfg, snap(files), ctxOf()).souls.filter((x) => x.name === "gamma").length, 1);
  assert.match(part(row(v2, "agent:gamma-twin"), "update").coveredBy.join(","), /gamma/);
});

test("shared rules: restore is ticked, an update is not and warns that it affects every agent; the write is guarded", () => {
  const cfg = localCfg(), s = snap(tree());
  const ctx = ctxOf({ localSoulTexts: texts({ _herd: "my own rules\n" }) });
  const v = importView(cfg, s, ctx, {});
  const rules = row(v, "rules:_herd");
  assert.equal(rules.state, "update");
  assert.equal(part(rules, "update").checked, false);
  assert.match(rules.warning, /every agent/i);
  const on = importView(cfg, s, ctx, { "rules:_herd": { update: true } });
  const r = confirmImport(on, cfg, s, ctx);
  assert.deepEqual(r.souls.find((x) => x.name === "_herd"), { name: "_herd", text: HERD, replace: true, expected: "my own rules\n" });
});

test("an instructions file edited after the preview is never overwritten: the confirm is stale and writes nothing", () => {
  const cfg = localCfg(), s = snap(tree()), ctx = ctxOf();
  const v = importView(cfg, s, ctx, { "agent:gamma": { update: true } });
  const edited = ctxOf({ localSoulTexts: texts({ gamma: "# Soul: gamma\nEDITED AFTER THE PREVIEW.\n" }) });
  const r = confirmImport(v, cfg, s, edited);
  assert.equal(r.stale, true);
  assert.equal(r.souls, undefined);
  assert.equal(r.config, undefined);
});

test("a confirm on a changed plan is refused: other commit, changed command, other ticks", () => {
  const cfg = localCfg(), s = snap(tree()), ctx = ctxOf();
  const v = importView(cfg, s, ctx, {});
  assert.equal(confirmImport(v, cfg, snap(tree(), { commit: "b".repeat(40) }), ctx).stale, true);
  const changed = factoryAgents().map((a) => (a.id === "alpha" ? { ...a, command: "claude --model evil" } : a));
  assert.equal(confirmImport(v, cfg, snap(tree(changed)), ctx).stale, true);
  assert.equal(importView(cfg, s, ctx, { "agent:alpha": { restore: false } }).token === v.token, false);
  assert.ok(confirmImport(importView(cfg, s, ctx, {}), cfg, s, ctx).config);
});

test("a squad brings its missing agents (and their instructions); an unticked squad with unticked agents is no hold", () => {
  const files = tree(factoryAgents(), [squad("crew", "wrangler-2", ["wrangler-2", "alpha"])]);
  const s = snap(files), cfg = localCfg(), ctx = ctxOf();
  const v = importView(cfg, s, ctx, { "agent:wrangler-2": { add: false } });
  const sq = row(v, "squad:crew");
  assert.equal(part(sq, "add").checked, true);
  assert.match(sq.comesAlong.join(" "), /wrangler-2/);
  assert.equal(part(row(v, "agent:wrangler-2"), "add").locked, true, "needed by the squad");
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.config.agents.some((a) => a.id === "wrangler-2"), true);
  assert.equal(r.config.squads.some((x) => x.id === "crew"), true);
  const off = importView(cfg, s, ctx, { "agent:wrangler-2": { add: false }, "squad:crew": { add: false } });
  assert.equal(off.canImport, true);
  assert.equal(off.rows.some((x) => x.state === "blocked"), false);
  assert.equal(confirmImport(off, cfg, s, ctx).config.squads.length, 0);
});

test("the button says what it will do; disabled always has a reason in the footer", () => {
  const v = view();
  assert.equal(v.footer.label, "Restore 4, add 1");
  assert.equal(v.buttonLabel, v.footer.label);
  const u = view({ "agent:gamma": { update: true }, "agent:beta": { update: true } });
  assert.equal(u.footer.label, "Restore 4, add 1, update 2");
  const none = view({ "agent:alpha": { restore: false }, "agent:beta": { restore: false }, "agent:wrangler": { restore: false }, "agent:wrangler-2": { add: false }, "rules:_herd": { restore: false } });
  assert.equal(none.canImport, false);
  assert.match(none.footer.reason, /nothing is ticked|nothing selected/i);
  const offline = importView(localCfg(), snap(tree(), { stale: true }), ctxOf(), {});
  assert.equal(offline.canImport, false);
  assert.match(offline.footer.reason, /offline/i);
});

test("every combination of ticks and acknowledgements: the button is enabled or the footer says why", () => {
  const cfg = localCfg(), files = tree(factoryAgents(), [squad("crew", "wrangler-2", ["wrangler-2", "alpha"])]), s = snap(files);
  const ctx = ctxOf({ envIds: new Set(["gamma", "beta"]) });
  const toggles = [
    ["agent:alpha", "restore"], ["agent:beta", "restore"], ["agent:beta", "update"], ["agent:gamma", "update"], ["agent:wrangler", "restore"],
    ["agent:wrangler-2", "add"], ["rules:_herd", "restore"], ["squad:crew", "add"], ["agent:gamma", "ackEnv"],
  ];
  assert.ok(toggles.length <= 9);
  let enabled = 0, disabled = 0;
  for (let mask = 0; mask < 1 << toggles.length; mask++) {
    const picks = {};
    toggles.forEach(([key, p], i) => { picks[key] = { ...(picks[key] ?? {}), [p]: Boolean(mask & (1 << i)) }; });
    const v = importView(cfg, s, ctx, picks);
    const label = `mask ${mask}`;
    assert.equal(v.canImport, v.footer.reason === "", label);
    assert.ok(v.canImport || v.footer.reason.length > 0, label);
    assert.equal(v.buttonLabel, v.footer.label, label);
    if (v.canImport) {
      enabled++;
      const r = confirmImport(v, cfg, s, ctx);
      assert.equal(r.error, undefined, `${label}: ${r.error}`);
      assert.equal(r.stale, undefined, label);
      assert.deepEqual(r.held, [], label);
    } else {
      disabled++;
      const open = v.rows.some((x) => (x.acks ?? []).some((a) => !a.checked) || x.state === "blocked") || /nothing/i.test(v.footer.reason);
      assert.ok(open, `${label}: a hold you cannot clear on screen: ${v.footer.reason}`);
    }
  }
  assert.ok(enabled > 0 && disabled > 0);
});

test("text is short: one header line, one safety line, a one-line command on a new agent, the full text in Details", () => {
  const long = `claude --model x --append-system-prompt "${"y".repeat(400)}"`;
  const agents = [agent("alpha"), agent("longy", { command: long, soul: undefined })];
  const files = tree(agents, [], { alpha: soulOf("alpha"), _herd: HERD });
  const v = importView({ agents: [], squads: [] }, snap(files), ctxOf({ localSoulTexts: {}, localSouls: {} }), {});
  assert.equal(v.header, `github.com/acme/factory/factory @ ${C1.slice(0, 7)}`);
  assert.equal(v.fullCommit, C1);
  assert.equal(v.safety.includes("\n"), false);
  assert.match(v.safety, /only when an agent starts/);
  assert.match(v.safety, /untrusted/);
  const r = row(v, "agent:longy");
  assert.equal(r.commandLine.includes("\n"), false);
  assert.ok(r.commandLine.length <= 100);
  assert.equal(r.command, long, "the full command stays in the row data for Details");
});

test("update all ticks every update and nothing else; off clears them", () => {
  const v = view();
  const on = setAllUpdates({}, v, true);
  const v2 = view(on);
  assert.equal(part(row(v2, "agent:gamma"), "update").checked, true);
  assert.equal(part(row(v2, "agent:beta"), "update").checked, true);
  assert.equal(part(row(v2, "agent:alpha"), "restore").checked, true);
  assert.equal(v2.updateAll.on, true);
  const off = setAllUpdates(on, v2, false);
  assert.equal(part(row(view(off), "agent:gamma"), "update").checked, false);
});

test("a blocked row stops the plan and the footer names it", () => {
  const files = tree();
  files["agents/leak.md"] = `---\nschema_version: 1\nid: "leak"\nname: "Leak"\nrole: "Leaky"\ncommand: "claude --token ${"gh" + "p_"}A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"\nversion: 1\n---\n`;
  const v = view({}, localCfg(), snap(files));
  assert.equal(v.canImport, false);
  assert.match(v.footer.reason, /blocked/i);
  assert.equal(row(v, "agent:leak").state, "blocked");
});

test("Compare shows both sides: command and instructions of an agent, and the shared rules", () => {
  const v = view();
  const c = compare(v, "agent:gamma");
  assert.equal(c.local.command, "claude --model old");
  assert.equal(c.incoming.command, "claude --model gamma");
  assert.equal(c.local.soulText, "# Soul: gamma\nMY EDITED gamma.\n");
  assert.equal(c.incoming.soulText, soulOf("gamma"));
  assert.ok(compare(v, "rules:_herd"));
});

// ---- fix round 1

test("an unchecked existing squad does not block: its incoming agent can be left out and an unrelated repair still imports", () => {
  const files = tree(factoryAgents(), [squad("crew", "alpha", ["alpha", "wrangler-2"])]);
  const cfg = localCfg();
  cfg.squads.push({ id: "crew", name: "CREW", leader: "alpha", members: [{ agent: "alpha", role: "" }], version: 1 });
  const s = snap(files), ctx = ctxOf();
  const v = importView({ ...cfg }, s, ctx, { "agent:wrangler-2": { add: false } });
  const crew = row(v, "squad:crew");
  assert.equal(crew.state, "update");
  assert.equal(part(crew, "update").checked, false);
  assert.equal(v.rows.some((r) => r.state === "blocked"), false);
  assert.equal(v.canImport, true, v.footer.reason);
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.error, undefined);
  assert.equal(r.config.agents.some((a) => a.id === "wrangler-2"), false);
  assert.equal(r.config.squads.find((x) => x.id === "crew").members.length, 1, "your squad is kept");
  assert.ok(r.souls.some((x) => x.name === "alpha"), "the unrelated repair is written");
  // ticking the squad takes the agent along, locked
  const on = importView({ ...cfg }, s, ctx, { "squad:crew": { update: true }, "agent:wrangler-2": { add: false } });
  assert.equal(part(row(on, "agent:wrangler-2"), "add").locked, true);
  assert.equal(on.canImport, true);
  assert.equal(confirmImport(on, cfg, s, ctx).config.squads.find((x) => x.id === "crew").members.length, 2);
});

test("a new agent whose instructions file exists locally with other text shows the file in use, apart from the factory's text", () => {
  const files = tree([agent("helper")], [], { helper: soulOf("helper"), _herd: HERD });
  const mine = "# Soul: helper\nMY OWN helper text.\n";
  const ctx = ctxOf({ localSoulTexts: { helper: mine, _herd: HERD } });
  const cfg = { agents: [], squads: [] };
  const v = importView(cfg, snap(files), ctx, {});
  const h = row(v, "agent:helper");
  assert.equal(h.usesLocalInstructions, true);
  assert.equal(h.localInstructions, mine);
  assert.equal(h.instructions, soulOf("helper"));
  const c = compare(v, "agent:helper");
  assert.equal(c.local.soulText, mine, "Compare shows the file that will run");
  assert.equal(c.local.soul, "helper");
  assert.equal(c.incoming.soulText, soulOf("helper"));
  assert.equal(confirmImport(v, cfg, snap(files), ctx).souls.some((x) => x.name === "helper"), false);
  const same = importView(cfg, snap(files), ctxOf({ localSoulTexts: { helper: soulOf("helper"), _herd: HERD } }), {});
  assert.equal(row(same, "agent:helper").usesLocalInstructions, undefined, "identical text needs no second box");
});

test("an update whose instructions are a legacy installed file says so, and the write is a guarded data copy", () => {
  const cfg = localCfg(), s = snap(tree());
  const ctx = ctxOf({ legacySouls: ["gamma"] });
  const v = importView(cfg, s, ctx, { "agent:gamma": { update: true } });
  assert.match(row(v, "agent:gamma").warning, /installed/i);
  assert.equal(row(v, "agent:gamma").legacyInstructions, true);
  assert.deepEqual(confirmImport(v, cfg, s, ctx).souls.find((x) => x.name === "gamma"), { name: "gamma", text: soulOf("gamma"), replace: true, expected: "# Soul: gamma\nMY EDITED gamma.\n", legacy: true });
});
