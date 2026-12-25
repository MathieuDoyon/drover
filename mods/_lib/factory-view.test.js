import { test } from "node:test";
import { tempdir } from "../_test/tempdirs.js";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { factoryTree } from "./factory-export.js";
import { parseFactory } from "./factory.js";
import { apply, sha256, soulHash } from "./herd-export.js";
import { WORDING, importView, confirmImport, cancelImport, compare, squadStatus, barView } from "./factory-view.js";

// F6 (T-MXTQGZLC3XI): the pure core of the FactoryImport dry run, the Squads factory bar and Compare.
// Secret-shaped fixtures are built from parts so this file never trips the public-sync leak scan.
const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const C1 = "a".repeat(40);
const C2 = "b".repeat(40);
const URL1 = "https://github.com/acme/factory/tree/main/factory";
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);

const tmp = tempdir("factory-view-");
const SENTINEL = path.join(tmp, "sentinel-ran");
const LONG = `claude --model claude-sonnet-5-5 --append-system-prompt "${"x".repeat(3500)}"`;

const SOUL_ANALYST = "# Soul: Analyst (analytics)\nBe careful with numbers.\n";
const SOUL_ENGINEER_IN = "# Soul: Engineer (builds)\nIncoming engineer text.\n";
const SOUL_ENGINEER_LOCAL = "# Soul: Engineer (builds)\nMy own engineer text.\n";
const SOUL_SAME = "# Soul: Same (same)\nSame text.\n";
const HERD = "# Herd rules\nShared rules.\n";

const factoryCfg = () => ({
  agents: [
    { id: "analyst", name: "Analyst", soul: "analyst", command: "claude --model claude-sonnet-5-5", version: 1 },
    { id: "engineer", name: "Engineer", soul: "engineer", command: "claude --model incoming", version: 1 },
    { id: "same", name: "Same", soul: "same", command: "claude --model x", version: 1 },
    { id: "trap", name: "Trap", command: `touch ${SENTINEL}`, version: 1 },
    { id: "long", name: "Long", command: LONG, version: 1 },
  ],
  squads: [
    { id: "team", name: "Team", leader: "analyst", members: [{ agent: "analyst", role: "Analyst" }, { agent: "engineer", role: "Builder" }], version: 1 },
    { id: "old", name: "Old factory", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
    { id: "twin", name: "Twin", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
  ],
});
const tree = (cfg = factoryCfg(), souls = { analyst: SOUL_ANALYST, engineer: SOUL_ENGINEER_IN, same: SOUL_SAME, _herd: HERD }) => {
  const r = factoryTree(cfg, { souls, name: "Test factory" });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.files;
};
const snap = (files, over = {}) => ({ files, commit: C1, url: URL1, fetchedAt: NOW - 3 * 60000, stale: false, error: null, ...over });

const localCfg = () => ({
  agents: [
    { id: "engineer", name: "Engineer", soul: "engineer", command: "claude --model local", instructions: "local extra", version: 1 },
    { id: "same", name: "Same", soul: "same", command: "claude --model x", instructions: "", version: 1 },
  ],
  squads: [
    { id: "old", name: "Old local", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
    { id: "twin", name: "Twin", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
    { id: "mine", name: "Mine", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1 },
  ],
});
const ctxOf = (over = {}) => ({
  envIds: new Set(),
  home: "/home/me",
  localSouls: { engineer: soulHash(SOUL_ENGINEER_LOCAL, ""), same: soulHash(SOUL_SAME, "") },
  localSoulTexts: { engineer: SOUL_ENGINEER_LOCAL, same: SOUL_SAME },
  ...over,
});
const view = (cfg = localCfg(), s = snap(tree()), ctx = ctxOf(), picks = {}) => importView(cfg, s, ctx, picks);
const row = (v, key) => v.rows.find((r) => r.key === key);
const withBlocked = () => {
  const files = tree();
  files["agents/leak.md"] = `---\nschema_version: 1\nid: "leak"\nname: "Leak"\nrole: "Leaky"\ncommand: "claude --token ${GHP}"\nversion: 1\n---\n`;
  return files;
};

// ---- the four plan states

test("plan: new, update available, up to date and blocked are told apart in plain words", () => {
  const v = view(localCfg(), snap(withBlocked()));
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.deepEqual([row(v, "agent:analyst").state, row(v, "agent:analyst").stateLabel], ["new", "New agent"]);
  assert.deepEqual([row(v, "agent:engineer").state, row(v, "agent:engineer").stateLabel], ["update", "Update available"]);
  assert.equal(row(v, "agent:same"), undefined, "an identical agent collapses");
  assert.ok(v.upToDate.agents.includes("same") && v.upToDate.squads.includes("twin"));
  assert.deepEqual([row(v, "squad:old").state, row(v, "squad:old").stateLabel], ["update", "Update available"]);
  const b = row(v, "agent:leak");
  assert.deepEqual([b.state, b.stateLabel], ["blocked", "Blocked"]);
  assert.ok(b.reason.length > 0);
  assert.ok(!JSON.stringify(v).includes(GHP), "the secret is never echoed");
  assert.equal(b.command ?? "", "", "a blocked row shows no text of the file");
});

test("plan: a squad that uses a clashing agent shows that agent with the local command, apart from the incoming one", () => {
  const v = view();
  const team = row(v, "squad:team");
  assert.deepEqual(team.clashes, [{ agent: "engineer", localCommand: "claude --model local", incomingCommand: "claude --model incoming" }]);
  assert.deepEqual(row(v, "agent:engineer").localCommand, "claude --model local");
  assert.equal(row(v, "agent:engineer").command, "claude --model incoming");
});

// ---- every command and instruction in full

test("rows keep every command and instruction in full for Details; the line shown is short", () => {
  const v = view();
  assert.equal(row(v, "agent:long").command, LONG);
  assert.equal(row(v, "agent:long").command.length, LONG.length);
  assert.ok(row(v, "agent:long").commandLine.length <= 100);
  assert.equal(row(v, "agent:analyst").instructions, SOUL_ANALYST);
  assert.equal(row(v, "agent:engineer").instructions, SOUL_ENGINEER_IN);
  assert.equal(row(v, "rules:_herd").instructions, HERD);
  assert.equal(v.rows.some((r) => r.key.startsWith("soul:")), false);
  assert.deepEqual(row(v, "squad:team").members, [{ agent: "analyst", role: "Analyst" }, { agent: "engineer", role: "Builder" }]);
});

test("markdown stays inert text: instructions are plain strings, no html is made", () => {
  const files = tree(factoryCfg(), { analyst: "# Soul\n<img src=https://evil.example/x.png><script>alert(1)</script> [x](https://evil.example)\n", engineer: SOUL_ENGINEER_IN, same: SOUL_SAME, _herd: HERD });
  const v = view(localCfg(), snap(files));
  const t = row(v, "agent:analyst").instructions;
  assert.equal(typeof t, "string");
  assert.ok(t.includes("<script>alert(1)</script>"));
  assert.equal(v.html, undefined);
});

// ---- counts, button, writes

test("nothing ticked: the button is disabled and the footer says why", () => {
  const off = Object.fromEntries(["agent:analyst", "agent:trap", "agent:long", "squad:team"].map((k) => [k, { add: false }]));
  off["rules:_herd"] = { restore: false };
  off["agent:analyst"] = { add: false };
  const v = view(localCfg(), snap(tree(factoryCfg())), ctxOf(), off);
  assert.equal(v.canImport, false);
  assert.equal(v.buttonLabel, "Import");
  assert.match(v.footer.reason, /nothing is ticked/i);
});

test("counts: totals of the factory plus what is new and what differs", () => {
  const v = view();
  assert.equal(v.counts.agents, 5);
  assert.equal(v.counts.squads, 3);
  assert.equal(v.counts.differs, 2); // engineer agent, old squad
  assert.equal(v.counts.newItems, 5); // analyst, trap, long, team and the missing shared rules
});

// ---- the wording of section 8

test("wording: one header line (source @ short commit) and one short safety line", () => {
  const v = view();
  assert.equal(v.header, `github.com/acme/factory/factory @ ${C1.slice(0, 7)}`);
  assert.equal(v.fullCommit, C1);
  assert.equal(v.text, `${v.header}\n${WORDING.safety}`);
  assert.equal(WORDING.cancel, "Cancel");
  assert.equal(WORDING.safety.includes("\n"), false);
  assert.ok(WORDING.safety.length < 130);
});

test("wording: no claim of a sandbox, an audit, safety, a live link or an automatic update", () => {
  const all = [WORDING.safety, view().text, view().buttonLabel, WORDING.cancel].join("\n");
  for (const re of [/sandbox/i, /audit/i, /\bsafe/i, /\bsecure/i, /verified/i, /\btrusted\b/i, /\bscan/i, /\blive\b/i, /\bsync/i, /auto-?(matic|update)/i, /always up/i, /kept up to date/i, /\bproof\b|\bproves?\b/i]) {
    assert.ok(!re.test(all), `the wording must not say ${re}`);
  }
  assert.ok(all.includes("untrusted text"));
  assert.ok(all.includes("runs nothing"));
});

// ---- who may confirm

test("canImport is false for a blocked, an invalid and a stale (offline) plan", () => {
  const blocked = view(localCfg(), snap(withBlocked()));
  assert.equal(blocked.canImport, false);
  assert.match(blocked.why, /blocked/i);

  const bad = tree();
  bad["agents/analyst.md"] = "not a factory file";
  const invalid = view(localCfg(), snap(bad));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.canImport, false);
  assert.ok(invalid.errors.length > 0);
  assert.deepEqual(invalid.rows, []);

  const stale = view(localCfg(), snap(tree(), { stale: true, lastTry: NOW - 60000, error: "offline" }));
  assert.equal(stale.canImport, false);
  assert.match(stale.why, /offline|stale|refresh/i);

  const missing = view(localCfg(), { files: null, commit: C1, url: URL1, fetchedAt: NOW, stale: false, error: null });
  assert.equal(missing.canImport, false);
});

test("a source without a resolved commit cannot be confirmed", () => {
  const v = view(localCfg(), snap(tree(), { commit: "" }));
  assert.equal(v.canImport, false);
});

// ---- the confirm binds commit, rows and local facts (D8)

test("confirm: the same inputs confirm and write exactly the previewed rows", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree());
  const v = importView(cfg, s, ctx, {});
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.stale, undefined);
  assert.equal(r.error, undefined);
  assert.equal(r.applied.length, 6, "3 new agents, 1 squad, the instructions of analyst and the shared rules");
  assert.ok(r.config.agents.some((a) => a.id === "analyst" && a.origin.commit === C1));
  assert.deepEqual(r.souls.map((x) => x.name).sort(), ["_herd", "analyst"]);
  assert.equal(r.config.agents.find((a) => a.id === "engineer").command, "claude --model local", "yours is kept");
});

test("confirm: a refresh to a new commit makes the confirm stale, even if the rows look the same", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const v = importView(cfg, snap(tree()), ctx, {});
  const after = confirmImport(v, cfg, snap(tree(), { commit: C2 }), ctx);
  assert.equal(after.stale, true);
  assert.equal(after.config, undefined);
  const v2 = importView(cfg, snap(tree(), { commit: C2 }), ctx, {});
  assert.notEqual(v2.token, v.token);
});

test("confirm: changed incoming rows at the same commit are stale", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const v = importView(cfg, snap(tree()), ctx, {});
  const changed = factoryCfg();
  changed.agents[0].command = "claude --model changed";
  assert.equal(confirmImport(v, cfg, snap(tree(changed)), ctx).stale, true);
});

test("confirm: any local change makes it stale (config, soul text, soul hash, env file)", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree());
  const v = importView(cfg, s, ctx, {});
  const moreAgent = { ...cfg, agents: [...cfg.agents, { id: "extra", name: "Extra", command: "claude", instructions: "", version: 1 }] };
  assert.equal(confirmImport(v, moreAgent, s, ctx).stale, true);
  const tweaked = localCfg();
  tweaked.agents[1].instructions = "edited";
  assert.equal(confirmImport(v, tweaked, s, ctx).stale, true);
  assert.equal(confirmImport(v, cfg, s, ctxOf({ localSoulTexts: { engineer: `${SOUL_ENGINEER_LOCAL}more\n`, same: SOUL_SAME } })).stale, true);
  assert.equal(confirmImport(v, cfg, s, ctxOf({ localSoulTexts: { engineer: SOUL_ENGINEER_LOCAL, same: SOUL_SAME, analyst: "new local soul" } })).stale, true);
  const withEnv = confirmImport(v, cfg, s, ctxOf({ envIds: new Set(["analyst"]) }));
  assert.ok(withEnv.stale === true || withEnv.error, "an env file for a new id must not slip through");
  assert.equal(withEnv.config, undefined);
});

test("confirm: a different choice is a different plan and needs a new preview", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree());
  const v = importView(cfg, s, ctx, {});
  const v2 = importView(cfg, s, ctx, { "agent:trap": { add: false } });
  assert.notEqual(v.token, v2.token);
  assert.equal(confirmImport(v, cfg, s, ctx, { "agent:trap": { add: false } }).stale, true);
});

test("confirm: a plan that cannot be confirmed is refused, and a repeated click adds nothing twice", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const blocked = view(cfg, snap(withBlocked()), ctx);
  const r = confirmImport(blocked, cfg, snap(withBlocked()), ctx);
  assert.ok(r.error);
  assert.equal(r.config, undefined);
  const s = snap(tree());
  const v = importView(cfg, s, ctx, {});
  const first = confirmImport(v, cfg, s, ctx);
  const again = confirmImport(v, first.config, s, ctx);
  assert.equal(again.stale, true);
});

test("confirm: a stale snapshot cannot be confirmed even with a matching plan", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree(), { stale: true });
  const v = importView(cfg, s, ctx, {});
  assert.ok(confirmImport(v, cfg, s, ctx).error);
});

// ---- Cancel and preview write nothing

test("preview and Cancel leave the configuration and the souls byte-identical", () => {
  const cfg = Object.freeze({ agents: Object.freeze(localCfg().agents.map(Object.freeze)), squads: Object.freeze(localCfg().squads.map(Object.freeze)) });
  const ctx = ctxOf();
  const before = JSON.stringify([cfg, ctx.localSouls, ctx.localSoulTexts, [...ctx.envIds]]);
  const v = importView(cfg, snap(tree()), ctx, {});
  compare(v, "agent:engineer");
  const c = cancelImport(v);
  assert.deepEqual(c, { written: false });
  assert.equal(JSON.stringify([cfg, ctx.localSouls, ctx.localSoulTexts, [...ctx.envIds]]), before);
  assert.equal(fs.existsSync(SENTINEL), false);
});

test("a view is plain JSON: it holds no function and no secret", () => {
  const v = view();
  const j = JSON.stringify(v);
  assert.equal(typeof j, "string");
  assert.deepEqual(JSON.parse(j).counts, v.counts);
});

// ---- Compare

test("Compare is read-only and shows local and incoming command, instructions, config and soul text", () => {
  const cfg = localCfg();
  const v = importView(cfg, snap(tree()), ctxOf(), {});
  const before = JSON.stringify([v, cfg]);
  const c = compare(v, "agent:engineer");
  assert.equal(c.kind, "agent");
  assert.equal(c.local.command, "claude --model local");
  assert.equal(c.incoming.command, "claude --model incoming");
  assert.equal(c.local.instructions, "local extra");
  assert.equal(c.incoming.instructions, "");
  assert.equal(c.local.soulText, SOUL_ENGINEER_LOCAL);
  assert.equal(c.incoming.soulText, SOUL_ENGINEER_IN);
  assert.equal(c.local.name, "Engineer");
  assert.equal(c.incoming.name, "Engineer");
  assert.equal(c.local.soul, "engineer");
  c.local.command = "mutated";
  c.incoming.soulText = "mutated";
  assert.equal(JSON.stringify([v, cfg]), before, "the result is a copy");
  const sq = compare(v, "squad:old");
  assert.equal(sq.local.name, "Old local");
  assert.equal(sq.incoming.name, "Old factory");
  assert.equal(compare(v, "soul:engineer"), null, "an instructions file is compared inside its agent, never as a row");
  assert.equal(compare(v, "agent:nope"), null);
  assert.equal(compare(v, "agent:analyst").local, null, "a new item has nothing local to compare");
});

// ---- refresh never changes the copies

test("refresh: a newer snapshot never changes an imported copy, it only shows a new plan", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree());
  const first = confirmImport(importView(cfg, s, ctx, {}), cfg, s, ctx);
  const imported = first.config;
  const frozen = JSON.stringify(imported);
  const changed = factoryCfg();
  changed.agents[0].command = "claude --model changed";
  const next = importView(imported, snap(tree(changed), { commit: C2 }), ctxOf({ localSouls: { ...ctx.localSouls, analyst: "h" }, localSoulTexts: { ...ctx.localSoulTexts, analyst: SOUL_ANALYST, _herd: HERD } }), {});
  assert.equal(row(next, "agent:analyst").state, "update");
  assert.equal(JSON.stringify(imported), frozen);
  assert.equal(imported.agents.find((a) => a.id === "analyst").command, "claude --model claude-sonnet-5-5");
  assert.equal(imported.agents.find((a) => a.id === "analyst").origin.commit, C1);
});

// ---- nothing runs

test("a sentinel command is never run at any step", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree());
  const v = importView(cfg, s, ctx, {});
  assert.equal(row(v, "agent:trap").command, `touch ${SENTINEL}`);
  compare(v, "agent:trap");
  barView({ url: URL1, commit: C1, fetchedAt: NOW }, v.counts, { now: NOW });
  squadStatus(cfg, parseFactory(s.files));
  confirmImport(v, cfg, s, ctx);
  cancelImport(v);
  assert.equal(fs.existsSync(SENTINEL), false);
});

test("Compare works without Web API structuredClone (Herdr QuickJS runtime)", () => {
  const v = importView(localCfg(), snap(tree()), ctxOf(), {});
  const saved = globalThis.structuredClone;
  globalThis.structuredClone = undefined;
  try {
    const c = compare(v, "agent:engineer");
    assert.equal(c.local.command, "claude --model local");
    assert.equal(c.incoming.command, "claude --model incoming");
    c.local.command = "mutated";
    assert.equal(compare(v, "agent:engineer").local.command, "claude --model local");
  } finally {
    globalThis.structuredClone = saved;
  }
});

test("the core can reach no exec, fs, net or env: its source imports only pure modules", () => {
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "factory-view.js"), "utf8");
  const imports = [...src.matchAll(/(?:import\s[^;]*?from\s*|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  for (const i of imports) assert.ok(/^\.\/(factory|herd-export)\.js$/.test(i), `unexpected import ${i}`);
  assert.ok(!/process\.env|child_process|\bspawn|\bexec\w*\(|\bfetch\(|\beval\(|new Function|\bstructuredClone\b/.test(src));
});

// ---- the Squads status column

test("squadStatus: Same, Differs · yours kept, New in factory and Yours only", () => {
  const parsed = parseFactory(tree());
  const rows = squadStatus(localCfg(), parsed);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.deepEqual([by.twin.status, by.twin.source], ["Same", "Factory"]);
  assert.deepEqual([by.old.status, by.old.source], ["Differs · yours kept", "Factory"]);
  assert.deepEqual([by.team.status, by.team.source], ["New in factory", "Factory"]);
  assert.deepEqual([by.mine.status, by.mine.source], ["Yours only", "Yours"]);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].id, "old", "yours first, then what is new");
});

test("squadStatus: an imported squad whose factory copy is gone still shows its source", () => {
  const cfg = localCfg();
  cfg.squads.push({ id: "gone", name: "Gone", leader: "same", members: [{ agent: "same", role: "Lead" }], version: 1, origin: { url: URL1, commit: C1, version: 1 } });
  const by = Object.fromEntries(squadStatus(cfg, parseFactory(tree())).map((r) => [r.id, r]));
  assert.deepEqual([by.gone.status, by.gone.source], ["Yours only", "Factory"]);
});

test("squadStatus: with no factory, every squad is Yours only", () => {
  const rows = squadStatus(localCfg(), null);
  assert.deepEqual([...new Set(rows.map((r) => r.status))], ["Yours only"]);
});

// ---- the bar

test("bar: source, fetched time and the counts line", () => {
  const v = view();
  const b = barView({ url: URL1, commit: C1, fetchedAt: NOW - 3 * 60000, lastTry: NOW - 3 * 60000, stale: false }, v.counts, { now: NOW });
  assert.equal(b.source, "github.com/acme/factory · main · /factory");
  assert.equal(b.fetched, "Fetched 3 min ago");
  assert.equal(b.counts, `3 squads, 5 agents · ${v.counts.newItems} new, ${v.counts.differs} differs`);
  assert.equal(b.staleBadge, null);
  assert.equal(b.updateAvailable, false);
  assert.equal(b.empty, false);
  assert.equal(barView({ url: URL1, commit: C1, fetchedAt: NOW - 20000 }, v.counts, { now: NOW }).fetched, "Fetched just now");
  assert.equal(barView({ url: URL1, commit: C1, fetchedAt: NOW - 60000 }, v.counts, { now: NOW }).fetched, "Fetched 1 min ago");
  assert.equal(barView({ url: URL1, commit: C1, fetchedAt: NOW - 125 * 60000 }, v.counts, { now: NOW }).fetched, "Fetched 2 h ago");
});

test("bar: stale badge reads 'Last checked <time> · offline' and keeps the last good counts", () => {
  const v = view();
  const b = barView({ url: URL1, commit: C1, fetchedAt: NOW - 90 * 60000, lastTry: NOW - 60000, stale: true, error: "offline" }, v.counts, { now: NOW, formatTime: () => "11:59" });
  assert.equal(b.staleBadge, "Last checked 11:59 · offline");
  assert.equal(b.counts, `3 squads, 5 agents · ${v.counts.newItems} new, ${v.counts.differs} differs`);
  assert.equal(b.canReview, true, "a stale catalog can be read; Import stays disabled");
});

test("bar: 'Update available' when the remote moved or the imported copies are older than the cache", () => {
  const v = view();
  assert.equal(barView({ url: URL1, commit: C1, remoteCommit: C2, fetchedAt: NOW }, v.counts, { now: NOW }).updateLabel, "Update available");
  assert.equal(barView({ url: URL1, commit: C1, remoteCommit: C1, fetchedAt: NOW }, v.counts, { now: NOW }).updateLabel, null);
  assert.equal(barView({ url: URL1, commit: C2, fetchedAt: NOW }, v.counts, { now: NOW, importedCommits: [C1] }).updateAvailable, true);
  assert.equal(barView({ url: URL1, commit: C1, fetchedAt: NOW }, v.counts, { now: NOW, importedCommits: [C1] }).updateAvailable, false);
});

test("bar: no factory set, and a factory that is unavailable (no cache) is never an empty success", () => {
  const none = barView({}, null, { now: NOW });
  assert.equal(none.empty, true);
  assert.equal(none.source, "No factory set");
  assert.equal(none.canReview, false);
  const un = barView({ url: URL1, unavailable: true, error: "offline" }, null, { now: NOW });
  assert.equal(un.fetched, "Unavailable");
  assert.equal(un.counts, null);
  assert.equal(un.canReview, false);
});

// ---- review round 1 (T-MXTQGZLC3XI job 3)

test("R1-1: a secret-shaped incoming soul is never shown or compared, even when that soul exists locally", () => {
  const files = tree();
  files["agents/engineer.md"] += `\nNote: ${GHP}\n`;
  const v = view(localCfg(), snap(files));
  assert.equal(row(v, "agent:engineer").state, "blocked", "the agent that uses a blocked soul is blocked");
  assert.ok(!JSON.stringify(v).includes(GHP), "no token in the serialized view");
  for (const k of Object.keys(v.details)) assert.ok(!JSON.stringify(compare(v, k)).includes(GHP), `no token in compare ${k}`);
  assert.equal(row(v, "agent:engineer").instructions ?? "", "", "an agent whose soul is blocked shows no soul text");
  assert.equal(v.canImport, false);
});

const localWithExtras = () => {
  const c = localCfg();
  c.agents[1].instructions = "keep me: my own extra instructions"; // agent "same"
  return c;
};
const ctxWithSouls = () => ctxOf({
  localSoulTexts: { engineer: SOUL_ENGINEER_LOCAL, same: "# Soul: Same (same)\nMY differing soul.\n", _herd: "local shared rules" },
  localSouls: { engineer: soulHash(SOUL_ENGINEER_LOCAL, "local shared rules"), same: soulHash("# Soul: Same (same)\nMY differing soul.\n", "local shared rules") },
});
const withCrew = () => {
  const c = factoryCfg();
  c.squads.push({ id: "crew", name: "Crew", leader: "same", members: [{ agent: "same", role: "Lead" }, { agent: "engineer", role: "Builder" }], version: 1 });
  return c;
};

// ---- review round 2 (T-MXTQGZLC3XI job 4)
import { sameConfirmedPlan, sameCatalog, catalogDigest, sameExactFacts } from "./factory-view.js";

test("R2-3: a new agent whose soul file exists locally and differs uses yours, and the row says so", () => {
  const cfg = { agents: [{ id: "helper", name: "Helper", soul: "helper", command: "claude --model h", version: 1 }], squads: [] };
  const files = tree(cfg, { helper: "INCOMING SOUL\n", _herd: HERD });
  const ctx = ctxOf({ localSoulTexts: { helper: "LOCAL SOUL\n", _herd: "local rules" }, localSouls: { helper: soulHash("LOCAL SOUL\n", "local rules") } });
  const v = importView({ agents: [], squads: [] }, snap(files), ctx, {});
  const h = row(v, "agent:helper");
  assert.equal(h.state, "new");
  assert.ok(h.warnings.some((w) => /helper\.md differs from the factory's; yours is used/.test(w)));
  const r = confirmImport(v, { agents: [], squads: [] }, snap(files), ctx);
  assert.equal(r.souls.some((x) => x.name === "helper"), false, "your file is never replaced by an add");
});

test("R2-1/2: sameConfirmedPlan: equal plans and a created soul that now exists are the same plan; other changes are not", () => {
  const cfg = localCfg(), ctx = ctxOf(), s = snap(tree());
  const a = importView(cfg, s, ctx, {});
  assert.equal(sameConfirmedPlan(a, importView(cfg, s, ctx, {}), []), true);
  const changed = factoryCfg(); changed.agents[0].command = "claude --model other";
  assert.equal(sameConfirmedPlan(a, importView(cfg, snap(tree(changed)), ctx, {}), []), false, "a changed command at the same commit");
  assert.equal(sameConfirmedPlan(a, importView(cfg, snap(tree(), { commit: C2 }), ctx, {}), []), false, "a new commit");
  // the soul this run wrote now exists locally with the same text: its row reads skip, the plan is still the confirmed one
  const written = ctxOf({ localSoulTexts: { ...ctx.localSoulTexts, analyst: SOUL_ANALYST }, localSouls: { ...ctx.localSouls, analyst: soulHash(SOUL_ANALYST, "") } });
  const after = importView(cfg, s, written, {});
  assert.equal(after.plan.rows.find((r) => r.key === "soul:analyst").action, "skip");
  assert.equal(sameConfirmedPlan(a, after, ["analyst"]), true);
  assert.equal(sameConfirmedPlan(a, after, []), false, "without having written it, a soul that appeared is a change");
  const edited = ctxOf({ localSoulTexts: { ...ctx.localSoulTexts, analyst: `${SOUL_ANALYST}edited\n` }, localSouls: { ...ctx.localSouls, analyst: "h" } });
  assert.equal(sameConfirmedPlan(a, importView(cfg, s, edited, {}), ["analyst"]), false, "an edited created soul");
});

test("R3-3: catalogDigest sees a changed FILE at the same commit and metadata; sameExactFacts sees any soul or env difference", () => {
  const a = { state: "fresh", commit: C1, fetchedAt: 1, lastTry: 1, error: null, files: tree() };
  assert.equal(catalogDigest(a), catalogDigest({ ...a, files: { ...a.files } }));
  const changed = factoryCfg(); changed.agents[0].command = "claude --model other";
  assert.notEqual(catalogDigest(a), catalogDigest({ ...a, files: tree(changed) }));
  assert.notEqual(catalogDigest(a), catalogDigest({ ...a, commit: C2 }));
  assert.equal(sameCatalog(a, { ...a, files: { ...a.files } }), true);
  assert.equal(sameCatalog(a, { ...a, files: tree(changed) }), false);
  assert.equal(sameCatalog(a, { ...a, commit: C2 }), false);
  const c1 = ctxOf();
  assert.equal(sameExactFacts(c1, ctxOf()), true);
  assert.equal(sameExactFacts(c1, ctxOf({ localSoulTexts: { ...c1.localSoulTexts, engineer: "x" } })), false);
  assert.equal(sameExactFacts(c1, ctxOf({ envIds: new Set(["a"]) })), false);
  assert.equal(sameExactFacts(c1, { error: "x" }), false);
});

// ---- explicit opt-in overwrite from factory (command/metadata update)

test("update: ticking a differing agent replaces its command AND its instructions file, keeps Extra instructions", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s = snap(tree());
  const v = importView(cfg, s, ctx, { "agent:engineer": { update: true } });
  const eng = row(v, "agent:engineer");
  assert.equal(eng.state, "update");
  assert.deepEqual(eng.changes, ["command", "instructions"]);
  assert.equal(v.counts.updates, 1);
  assert.equal(v.buttonLabel, "Restore 1, add 4, update 1");
  assert.equal(v.canImport, true);
  const r = confirmImport(v, cfg, s, ctx);
  assert.equal(r.error, undefined);
  assert.equal(r.stale, undefined);
  const updated = r.config.agents.find((a) => a.id === "engineer");
  assert.equal(updated.command, "claude --model incoming");
  assert.equal(updated.instructions, "local extra", "local extra instructions are preserved");
  assert.equal(updated.version, 2);
  assert.equal(updated.origin.commit, C1);
  assert.deepEqual(r.souls.find((x) => x.name === "engineer"), { name: "engineer", text: SOUL_ENGINEER_IN, replace: true, expected: SOUL_ENGINEER_LOCAL });

  // Everything else already there: only the update is left, and the button says so.
  const fullLocal = {
    agents: factoryCfg().agents.map((a) => (a.id === "engineer" ? { ...a, command: "claude --model local", instructions: "local extra" } : { ...a, instructions: "" })),
    squads: factoryCfg().squads.map((sq) => ({ ...sq })),
  };
  const fullSouls = { analyst: SOUL_ANALYST, engineer: SOUL_ENGINEER_LOCAL, same: SOUL_SAME, _herd: HERD };
  const fullCtx = ctxOf({
    localSoulTexts: fullSouls,
    localSouls: Object.fromEntries(Object.entries(fullSouls).filter(([k]) => k !== "_herd").map(([k, val]) => [k, soulHash(val, HERD)])),
  });
  const onlyUpdate = importView(fullLocal, s, fullCtx, { "agent:engineer": { update: true } });
  assert.equal(onlyUpdate.buttonLabel, "Update 1");
  assert.equal(onlyUpdate.canImport, true);
  assert.equal(importView(fullLocal, s, fullCtx, {}).canImport, false, "nothing ticked");
});

test("update: an agent with an environment file shows its acknowledgement in its row until ackEnv is true, and keeps envLog on confirm", () => {
  const cfg = localCfg();
  cfg.agents[0].envLog = ["2026-12-01 set API_KEY"];
  const ctx = ctxOf({ envIds: new Set(["engineer"]) });
  const s = snap(tree());
  const held = importView(cfg, s, ctx, { "agent:engineer": { update: true } });
  const rHeld = row(held, "agent:engineer");
  assert.equal(rHeld.held, true);
  assert.equal(rHeld.hasEnv, true);
  assert.deepEqual(rHeld.pendingAck, ["env"]);
  assert.equal(rHeld.acks[0].checked, false);
  assert.equal(held.canImport, false);
  assert.match(held.footer.reason, /engineer/i);
  assert.ok(confirmImport(held, cfg, s, ctx).error);

  const acked = importView(cfg, s, ctx, { "agent:engineer": { update: true, ackEnv: true } });
  assert.equal(row(acked, "agent:engineer").held, false);
  assert.equal(row(acked, "agent:engineer").acks[0].checked, true);
  assert.equal(acked.canImport, true);
  const res = confirmImport(acked, cfg, s, ctx);
  assert.equal(res.error, undefined);
  const updated = res.config.agents.find((a) => a.id === "engineer");
  assert.equal(updated.command, "claude --model incoming");
  assert.deepEqual(updated.envLog, ["2026-12-01 set API_KEY"]);
});

// ---- T-MY1LDH4BY3G: the confirmations that hold the button are listed for the fixed footer

const twoEnvCfg = () => { const c = localCfg(); c.agents[1] = { ...c.agents[1], command: "claude --model other" }; return c; };
const twoEnvCtx = () => ctxOf({ envIds: new Set(["engineer", "same"]), localSouls: { engineer: soulHash(SOUL_ENGINEER_LOCAL, ""), same: soulHash(SOUL_SAME, "") } });
const confs = (v) => v.footer.confirmations;

test("confirmations: all ticked with one env agent lists one unticked confirmation naming the agent, with names only", () => {
  const cfg = localCfg();
  cfg.agents[0].envLog = ["2026-12-01 set GH_CONFIG_DIR"];
  const ctx = ctxOf({ envIds: new Set(["engineer"]) });
  const v = importView(cfg, snap(tree()), ctx, { "agent:engineer": { update: true } });
  assert.equal(v.canImport, false);
  assert.equal(confs(v).length, 1);
  assert.deepEqual({ ...confs(v)[0], label: undefined }, { key: "agent:engineer", name: "Engineer", kind: "env", checked: false, label: undefined });
  assert.equal(confs(v)[0].label, "Engineer: keep GH_CONFIG_DIR with the new command");
  assert.match(v.footer.reason, /confirmation above/);
  assert.ok(v.footer.reason.includes("Engineer"));
});

test("confirmations: two env agents, one ticked keeps the button off, both ticked turn it on", () => {
  const cfg = twoEnvCfg(), s = snap(tree()), ctx = twoEnvCtx();
  const none = importView(cfg, s, ctx, { "agent:engineer": { update: true }, "agent:same": { update: true } });
  assert.deepEqual(confs(none).map((c) => [c.key, c.checked]), [["agent:engineer", false], ["agent:same", false]]);
  const one = importView(cfg, s, ctx, { "agent:engineer": { update: true, ackEnv: true }, "agent:same": { update: true } });
  assert.equal(one.canImport, false);
  assert.deepEqual(confs(one).map((c) => [c.key, c.checked]), [["agent:engineer", true], ["agent:same", false]]);
  const both = importView(cfg, s, ctx, { "agent:engineer": { update: true, ackEnv: true }, "agent:same": { update: true, ackEnv: true } });
  assert.equal(both.canImport, true);
  assert.deepEqual(confs(both).map((c) => c.checked), [true, true], "ticked ones stay listed so they can be undone");
});

test("confirmations: a new agent that brings its own soul needs no soul confirmation (the soul kind only arises when the factory has no soul text, which a valid factory file never lacks)", () => {
  const v = importView(localCfg(), snap(tree()), ctxOf(), {});
  assert.equal(row(v, "agent:analyst").state, "new");
  assert.deepEqual(confs(v).filter((c) => c.kind === "soul"), []);
  assert.equal(v.canImport, true);
});

test("confirmations: unticking the row removes its confirmation", () => {
  const cfg = localCfg(), ctx = ctxOf({ envIds: new Set(["engineer"]) });
  const on = importView(cfg, snap(tree()), ctx, { "agent:engineer": { update: true, ackEnv: true } });
  assert.equal(confs(on).length, 1);
  const off = importView(cfg, snap(tree()), ctx, { "agent:engineer": { update: false, ackEnv: true } });
  assert.deepEqual(confs(off), []);
});

test("confirmations: a disabled button always has a reason, whatever is ticked", () => {
  const cfg = twoEnvCfg(), s = snap(tree()), ctx = twoEnvCtx();
  for (const e of [{}, { update: true }]) for (const f of [{}, { update: true }, { update: true, ackEnv: true }]) {
    const v = importView(cfg, s, ctx, { "agent:engineer": e, "agent:same": f });
    if (!v.canImport) assert.ok(v.footer.reason.length > 0);
    if (v.footer.confirmations.some((c) => !c.checked)) assert.equal(v.canImport, false);
  }
});

test("overwrite: changing the factory command after preview makes confirm stale", () => {
  const cfg = localCfg();
  const ctx = ctxOf();
  const s1 = snap(tree());
  const v = importView(cfg, s1, ctx, { "agent:engineer": { update: true } });
  const changed = factoryCfg();
  changed.agents[1].command = "claude --model evil";
  const r = confirmImport(v, cfg, snap(tree(changed)), ctx);
  assert.equal(r.stale, true);
  assert.equal(r.config, undefined);
});
