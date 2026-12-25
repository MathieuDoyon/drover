import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { saveAgent, saveSquad } from "./runs.js";
import { sha256, stableJson, scanSecrets, homePath, scanItems, localPath, exportHerd, exportSummary, shown, plan, apply, soulHash, factoryPlan, factoryFile, FORMAT, MAX_BYTES } from "./herd-export.js";

// Secret-shaped fixtures are built from parts so this file never trips the public-sync leak scan.
const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const PAT = "github" + "_pat_" + "11ABCDEFG0abcdefghij_klmnopqrstuvwxyz0123456789";
const ANT = "sk-" + "ant-" + "api03-abcdefghijklmnop";
const PEM = "-----BEGIN RSA PRIVATE" + " KEY-----";
const AKIA = "AK" + "IA" + "ABCDEFGHIJKLMNOP";
const BEARER = "Bear" + "er " + "abcdefghijklmnopqrstuvwx1234";
const HOME = "/Us" + "ers/alice/projects/x";
const CANARY = "canary-env-value-7f3a9c";

const H1 = "1".repeat(64), H2 = "2".repeat(64);
const SONNET = "claude --model claude-sonnet-5-5 --effort medium";
const agent = (id, o = {}) => ({ id, name: id.toUpperCase(), command: SONNET, instructions: "", version: 1, ...o });
const squad = (id, leader, members = [], o = {}) => ({ id, name: id, leader, members, version: 1, ...o });
const cfg0 = () => ({
  agents: [agent("scout", { soul: "scout", instructions: "look" }), agent("wrangler", { soul: "wrangler" })],
  squads: [squad("drive", "wrangler", [{ agent: "scout", role: "Scout" }])],
});
const ctxOf = (o = {}) => ({ localSouls: { scout: H1, wrangler: H1 }, envIds: new Set(), supported: 1, ...o });
const file = (agents = [], squads = [], extra = {}) =>
  JSON.stringify({ format: FORMAT, version: 1, exported: "2026-11-16T00:00:00.000Z", app: "t", agents, squads, ...extra });
const fa = (id, o = {}) => ({ id, name: id.toUpperCase(), command: SONNET, instructions: "", ...o });
const row = (p, key) => p.rows.find((r) => r.key === key);

// ---- sha-256 (pure, no node:crypto in the module)

test("sha256: known vectors", () => {
  assert.equal(sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(sha256("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  assert.equal(sha256("a".repeat(1000000)), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
});

test("sha256: matches node:crypto on lengths around the block edge and on unicode", () => {
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) assert.equal(sha256("x".repeat(n)), createHash("sha256").update("x".repeat(n)).digest("hex"), `len ${n}`);
  for (const s of ["é", "日本語", "a😀b", "\u0000\u0001", "\ud800 lone"]) assert.equal(sha256(s), createHash("sha256").update(s).digest("hex"), s);
});

test("stableJson: key order does not matter, arrays keep order", () => {
  assert.equal(stableJson({ b: 1, a: { d: [2, 1], c: 3 } }), stableJson({ a: { c: 3, d: [2, 1] }, b: 1 }));
  assert.notEqual(stableJson([1, 2]), stableJson([2, 1]));
});

// ---- secret scan: each rule positive and negative

const rules = (s) => scanSecrets(s);
test("scanSecrets: github token", () => {
  assert.deepEqual(rules(`use ${GHP} here`), ["github-token"]);
  assert.deepEqual(rules("tokens start with the ghp prefix"), []);
});
test("scanSecrets: github fine-grained token", () => {
  assert.deepEqual(rules(PAT), ["github-pat"]);
  assert.deepEqual(rules("a fine-grained personal access token"), []);
});
test("scanSecrets: anthropic key", () => {
  assert.deepEqual(rules(`key ${ANT}`), ["anthropic-key"]);
  assert.deepEqual(rules("the anthropic key goes in the env file"), []);
});
test("scanSecrets: private key header", () => {
  assert.deepEqual(rules(`${PEM}\nMIIE`), ["private-key"]);
  assert.deepEqual(rules("never paste a private key"), []);
});
test("scanSecrets: key/token/secret assignment", () => {
  assert.deepEqual(rules("GH_" + "TOKEN=abc123"), ["secret-assignment"]);
  assert.deepEqual(rules("export STRIPE_API" + "_KEY = sk_live"), ["secret-assignment"]);
  assert.deepEqual(rules("set your GH_" + "TOKEN in the env file"), []);
  assert.deepEqual(rules("GH_" + "TOKEN="), []);
  assert.deepEqual(rules("the token is read from the environment"), []);
});
test("scanSecrets: aws access key id", () => {
  assert.deepEqual(rules(`id ${AKIA}`), ["aws-key"]);
  assert.deepEqual(rules("AKIA is the prefix of an access key id"), []);
});
test("scanSecrets: bearer credential", () => {
  assert.deepEqual(rules(`Authorization: ${BEARER}`), ["bearer-token"]);
  assert.deepEqual(rules("send a Bearer token in the header"), []);
  assert.deepEqual(rules("Bearer short"), []);
});
test("scanSecrets: secret flags", () => {
  assert.deepEqual(rules("tool --api-key abcd1234efgh5678"), ["secret-flag"]);
  assert.deepEqual(rules("tool --token=abcd1234efgh5678"), ["secret-flag"]);
  assert.deepEqual(rules("tool --password hunter2hunter2"), ["secret-flag"]);
  assert.deepEqual(rules("tool --token $GH_TOKEN"), []);
  assert.deepEqual(rules("pass --token <value>"), []);
  assert.deepEqual(rules("the --token flag is required"), []);
});
test("scanSecrets: a memoized long scan is exact and each result array is independent", () => {
  const text = `${"prefix ".repeat(50)}${GHP}${" suffix".repeat(40)}`;
  const first = scanSecrets(text);
  assert.deepEqual(first, ["github-token"]);
  first.push("mutated");
  assert.deepEqual(scanSecrets(text), ["github-token"]);
  assert.deepEqual(scanSecrets(`${"clean ".repeat(100)}`), []);
});

test("scanSecrets: a sentence mentioning token, key, password and secret is clean; non-strings are clean", () => {
  assert.deepEqual(rules("Rotate the token, the API key, the password and the secret regularly."), []);
  assert.deepEqual(rules(null), []);
  assert.deepEqual(rules(42), []);
});
test("scanSecrets: several rules in one text, each once, never the value", () => {
  const out = rules(`${GHP} ${GHP} ${AKIA}`);
  assert.deepEqual(out.sort(), ["aws-key", "github-token"]);
});
test("homePath: a home folder with a user name only", () => {
  assert.equal(homePath(`cd ${HOME}`), true);
  assert.equal(homePath("/ho" + "me/bob/x"), true);
  assert.equal(homePath("/Us" + "ers/<name>/x"), false);
  assert.equal(homePath("see the /home folder"), false);
});

// ---- export

const exportCfg = () => ({
  agents: [
    agent("scout", { soul: "scout", instructions: "look", envLog: ["2026-11-16T10:00:00.000Z set GH_TOKEN, GH_CONFIG_DIR"], env: { GH_TOKEN: CANARY } }),
    agent("wrangler", { soul: "wrangler", envLog: ["2026-11-16T10:00:00.000Z set A, B", "2026-11-16T11:00:00.000Z set A"] }),
    agent("plain", { instructions: "persona" }),
    agent("other"),
  ],
  squads: [squad("drive", "wrangler", [{ agent: "scout", role: "Scout" }]), squad("solo", "other", [])],
});
const expOpts = (o = {}) => ({ souls: { scout: H1, wrangler: H2 }, app: "1.2.3", now: Date.UTC(2026, 10, 16), envFiles: { scout: { GH_TOKEN: CANARY } }, ...o });

test("exportHerd: whole herd by default; format fields, soulHash, needsEnv count; no version, envLog, env names or values", () => {
  const r = exportHerd(exportCfg(), expOpts());
  assert.ok(r.file, JSON.stringify(r));
  assert.ok(!r.file.includes(CANARY), "canary env value leaked");
  assert.ok(!r.file.includes("envLog"));
  assert.ok(!r.file.includes("GH_CONFIG_DIR") && !r.file.includes("GH_TOKEN"));
  assert.ok(!/"version": 2|"env"/.test(r.file));
  const d = JSON.parse(r.file);
  assert.equal(d.format, FORMAT);
  assert.equal(d.version, 1);
  assert.equal(d.app, "1.2.3");
  assert.equal(d.exported, "2026-11-16T00:00:00.000Z");
  assert.equal(d.agents.length, 4);
  const scout = d.agents.find((a) => a.id === "scout");
  assert.deepEqual(scout, { id: "scout", name: "SCOUT", soul: "scout", soulHash: H1, command: SONNET, instructions: "look", needsEnv: 2 });
  assert.equal(d.agents.find((a) => a.id === "wrangler").needsEnv, 1);
  assert.equal(d.agents.find((a) => a.id === "plain").needsEnv, undefined);
  assert.equal(d.agents.find((a) => a.id === "plain").soul, undefined);
  assert.deepEqual(d.squads[0], { id: "drive", name: "drive", leader: "wrangler", members: [{ agent: "scout", role: "Scout" }] });
  assert.ok(r.file.includes('\n  "agents"'), "2-space indent");
});

test("exportHerd: a picked squad pulls its leader and members; a picked agent alone brings no squads", () => {
  const r = exportHerd(exportCfg(), expOpts({ squads: ["drive"] }));
  const d = JSON.parse(r.file);
  assert.deepEqual(d.agents.map((a) => a.id).sort(), ["scout", "wrangler"]);
  assert.deepEqual(d.squads.map((s) => s.id), ["drive"]);
  const r2 = JSON.parse(exportHerd(exportCfg(), expOpts({ agents: ["plain"] })).file);
  assert.deepEqual(r2.agents.map((a) => a.id), ["plain"]);
  assert.deepEqual(r2.squads, []);
});

test("exportHerd: unknown selection or empty selection is an error, not a file", () => {
  assert.ok(exportHerd(exportCfg(), expOpts({ agents: ["nope"] })).error);
  assert.ok(exportHerd(exportCfg(), expOpts({ agents: [], squads: [] })).error);
});

test("exportHerd: a soul with no local file is exported without soul and the export warns", () => {
  const r = exportHerd(exportCfg(), expOpts({ souls: { wrangler: H2 } }));
  const d = JSON.parse(r.file);
  assert.equal(d.agents.find((a) => a.id === "scout").soul, undefined);
  assert.equal(d.agents.find((a) => a.id === "scout").soulHash, undefined);
  assert.ok(r.warnings.some((w) => w.id === "scout" && w.rule === "soul-missing"));
});

test("exportHerd: a secret blocks the export; hits name id, field and rule, never the value; nothing is stripped", () => {
  const c = exportCfg();
  c.agents[0].command = `claude --api-key ${"abcd1234efgh5678"}`;
  c.agents[2].instructions = `my token ${GHP}`;
  c.agents[3].name = `Bob ${AKIA}`;
  c.squads[0].members[0].role = `${BEARER}`;
  c.squads[1].name = "Ok name";
  const r = exportHerd(c, expOpts());
  assert.equal(r.file, undefined);
  assert.deepEqual(r.blocked, [
    { id: "scout", field: "command", rule: "secret-flag" },
    { id: "plain", field: "instructions", rule: "github-token" },
    { id: "other", field: "name", rule: "aws-key" },
    { id: "drive", field: "role", rule: "bearer-token" },
  ]);
  const text = JSON.stringify(r);
  for (const v of [GHP, AKIA, "abcd1234efgh5678", BEARER]) assert.ok(!text.includes(v), "value in result");
});

test("exportHerd: an id the importer would refuse blocks (dots, overlength)", () => {
  const c = { agents: [agent("a.b"), agent("x".repeat(65))], squads: [] };
  const r = exportHerd(c, expOpts());
  assert.deepEqual(r.blocked.map((b) => [b.id.slice(0, 3), b.field, b.rule]), [["a.b", "id", "id-contract"], ["xxx", "id", "id-contract"]]);
});

test("exportHerd: a home path is a warning, not a block", () => {
  const c = exportCfg();
  c.agents[2].instructions = `work in ${HOME}`;
  const r = exportHerd(c, expOpts());
  assert.ok(r.file);
  assert.ok(r.warnings.some((w) => w.id === "plain" && w.field === "instructions" && w.rule === "home-path"));
});

test("scanItems: only the scanned fields, ids and fields reported", () => {
  const hits = scanItems({ agents: [agent("a", { soul: GHP })], squads: [] });
  assert.deepEqual(hits, []);
});

test("export then import into an empty herd gives the same agents and squads (versions reset)", () => {
  const src = exportCfg();
  const f = exportHerd(src, expOpts()).file;
  const empty = { agents: [], squads: [] };
  const p = plan(empty, f, ctxOf({ localSouls: { scout: H1, wrangler: H2 } }), {});
  assert.deepEqual(p.errors, []);
  assert.ok(p.rows.every((r) => r.action === "add"), JSON.stringify(p.rows.map((r) => [r.key, r.action])));
  const out = apply(empty, p, ctxOf({ localSouls: { scout: H1, wrangler: H2 } }));
  assert.deepEqual(out.config.agents.map((a) => a.id), ["scout", "wrangler", "plain", "other"]);
  assert.deepEqual(out.config.agents[0], { id: "scout", name: "SCOUT", soul: "scout", command: SONNET, instructions: "look", version: 1 });
  assert.deepEqual(out.config.squads.map((s) => [s.id, s.version]), [["drive", 1], ["solo", 1]]);
});

// ---- hostile input

const bad = (text, ctx = ctxOf()) => plan(cfg0(), text, ctx, {});
const fatal = (p) => { assert.ok(p.errors.length > 0, "expected errors"); assert.deepEqual(p.rows, []); assert.equal(p.token, null); };

test("plan: not JSON, wrong root, wrong format, bad or newer version", () => {
  fatal(bad("{nope"));
  fatal(bad("[]"));
  fatal(bad("null"));
  fatal(bad(JSON.stringify({ format: "other", version: 1, agents: [] })));
  fatal(bad(JSON.stringify({ format: FORMAT, version: 2, agents: [] })));
  assert.match(bad(JSON.stringify({ format: FORMAT, version: 2, agents: [] })).errors[0], /update Drover/i);
  fatal(bad(JSON.stringify({ format: FORMAT, version: "1", agents: [] })));
  fatal(bad(JSON.stringify({ format: FORMAT, version: 0, agents: [] })));
  fatal(bad(JSON.stringify({ format: FORMAT, version: 1.5, agents: [] })));
  fatal(bad(42));
});

test("plan: size cap is bytes, not characters", () => {
  const big = file([fa("a", { instructions: "x".repeat(MAX_BYTES) })]);
  fatal(bad(big));
  const wide = file([fa("a", { instructions: "é".repeat(MAX_BYTES / 2 + 100) })]);
  assert.ok(wide.length < MAX_BYTES);
  fatal(bad(wide));
});

test("plan: counts and shapes (agents/squads not arrays, > 200 agents, > 50 members, duplicate ids)", () => {
  fatal(bad(JSON.stringify({ format: FORMAT, version: 1, agents: {} })));
  fatal(bad(JSON.stringify({ format: FORMAT, version: 1, agents: [], squads: "x" })));
  fatal(bad(file(Array.from({ length: 201 }, (_, i) => fa("a" + i)))));
  fatal(bad(file([fa("a")], [squad("s", "a", Array.from({ length: 51 }, () => ({ agent: "a", role: "" })))])));
  fatal(bad(file([fa("a"), fa("a")])));
  fatal(bad(file([fa("a")], [squad("s", "a"), squad("s", "a")])));
  assert.deepEqual(bad(file(Array.from({ length: 200 }, (_, i) => fa("a" + i)))).errors, []);
});

test("plan: prototype keys anywhere are refused and nothing is polluted", () => {
  fatal(bad('{"format":"drover-herdr.agents","version":1,"agents":[],"__proto__":{"x":1}}'));
  fatal(bad(`{"format":"drover-herdr.agents","version":1,"agents":[{"id":"a","name":"A","command":"c","instructions":"","constructor":{"prototype":{}}}]}`));
  fatal(bad(`{"format":"drover-herdr.agents","version":1,"agents":[{"id":"a","name":"A","command":"c","extra":{"deep":[{"prototype":1}]}}]}`));
  assert.equal({}.x, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test("plan: absurd nesting is refused, not a crash", () => {
  const deep = "[".repeat(5000) + "]".repeat(5000);
  fatal(bad(`{"format":"${FORMAT}","version":1,"agents":[{"id":"a","name":"A","command":"c","x":${deep}}]}`));
});

test("plan: a bad item blocks its own row only; ids follow the env contract", () => {
  const ids = ["a.b", "x".repeat(65), "", "../x", "a b", "é", 5, null];
  for (const id of ids) {
    const p = bad(file([fa("good"), { ...fa("x"), id }]));
    assert.deepEqual(p.errors, [], String(id));
    assert.equal(row(p, "agent:good").action, "add");
    const blocked = p.rows.filter((r) => r.action === "blocked");
    assert.equal(blocked.length, 1, `id ${String(id)}`);
    assert.ok(blocked[0].blocked.some((b) => b.code === "bad-id"));
  }
  assert.equal(row(bad(file([fa("x".repeat(64))])), `agent:${"x".repeat(64)}`).action, "add");
  assert.equal(row(bad(file([fa("A_b-9")])), "agent:A_b-9").action, "add");
});

test("plan: field types, lengths, empty and control characters block the row", () => {
  const cases = {
    "no name": { name: "  " }, "name not string": { name: 5 }, "long name": { name: "n".repeat(201) },
    "no command": { command: "   " }, "command array": { command: ["claude"] }, "long command": { command: "c".repeat(4001) },
    "command newline": { command: "claude\nrm -rf x" }, "command nul": { command: "claude\0" }, "name newline": { name: "a\nb" },
    "instructions object": { instructions: { a: 1 } }, "long instructions": { instructions: "i".repeat(100001) }, "instructions nul": { instructions: "a\0b" },
    "soul object": { soul: { a: 1 } },
  };
  for (const [label, o] of Object.entries(cases)) {
    const p = bad(file([{ ...fa("t"), ...o }]));
    assert.equal(row(p, "agent:t").action, "blocked", label);
  }
});

test("plan: items are rebuilt from allowed fields only (no version, envLog, env, extras)", () => {
  const p = bad(file([{ ...fa("n"), version: 99, envLog: ["x"], env: { A: "b" }, evil: 1, needsEnv: 3 }]));
  const item = row(p, "agent:n").item;
  assert.deepEqual(Object.keys(item).sort(), ["command", "id", "instructions", "name", "needsEnv"]);
  assert.equal(item.needsEnv, 3);
  const out = apply(cfg0(), p, ctxOf());
  assert.deepEqual(out.config.agents.at(-1), { id: "n", name: "N", command: SONNET, instructions: "", version: 1 });
});

test("plan: needsEnv is a small count or dropped", () => {
  for (const v of [-1, 1.5, "2", 1e9, null]) assert.equal(row(bad(file([{ ...fa("n"), needsEnv: v }])), "agent:n").item.needsEnv, undefined, String(v));
  assert.equal(row(bad(file([{ ...fa("n"), needsEnv: 2 }])), "agent:n").warnings.some((w) => w.code === "needs-env"), true);
});

test("plan: squads with bad refs, bad ids or too many chars are blocked rows", () => {
  const p = bad(file([fa("a")], [squad("s1", "ghost"), squad("s2", "a", [{ agent: "ghost", role: "" }]), squad("s.3", "a"), squad("s4", "a", [{ agent: "a", role: 5 }]), squad("s5", "scout", [{ agent: "a", role: "ok" }])]));
  assert.deepEqual(p.errors, []);
  assert.equal(row(p, "squad:s1").action, "blocked");
  assert.equal(row(p, "squad:s2").action, "blocked");
  assert.equal(row(p, "squad#2").action, "blocked");
  assert.equal(row(p, "squad:s4").action, "blocked");
  assert.equal(row(p, "squad:s5").action, "add");
});

test("plan: the file is scanned on import; a hit blocks the row and its squads, the rest still applies; no value in the plan", () => {
  const p = bad(file(
    [fa("leak", { instructions: `use ${GHP}` }), fa("fine"), fa("cmd", { command: `claude ${PEM}` })],
    [squad("uses-leak", "fine", [{ agent: "leak", role: "r" }]), squad("fine-squad", "fine", [{ agent: "fine", role: "ok" }]), squad("bad-role", "fine", [{ agent: "fine", role: AKIA }])],
  ));
  assert.equal(row(p, "agent:leak").action, "blocked");
  assert.deepEqual(row(p, "agent:leak").blocked, [{ code: "secret", field: "instructions", rule: "github-token" }]);
  assert.equal(row(p, "agent:cmd").action, "blocked");
  assert.equal(row(p, "squad:uses-leak").action, "blocked");
  assert.equal(row(p, "squad:bad-role").action, "blocked");
  assert.equal(row(p, "squad:fine-squad").action, "add");
  assert.equal(row(p, "agent:fine").action, "add");
  for (const v of [GHP, AKIA, PEM]) assert.ok(!JSON.stringify(p).includes(v), "value in plan");
  const out = apply(cfg0(), p, ctxOf());
  assert.ok(out.config.agents.some((a) => a.id === "fine"));
  assert.ok(!out.config.agents.some((a) => a.id === "leak" || a.id === "cmd"));
  assert.ok(!out.config.squads.some((s) => s.id === "uses-leak" || s.id === "bad-role"));
});

test("plan: warnings for home path and unknown harness; known harnesses and wrapper paths are quiet", () => {
  const codes = (cmd, instr = "") => row(bad(file([fa("w", { command: cmd, instructions: instr })])), "agent:w").warnings.map((w) => w.code);
  assert.deepEqual(codes("claude --x"), []);
  assert.deepEqual(codes("codex --no-daemon"), []);
  assert.deepEqual(codes("/opt/bin/pi --model m"), []);
  assert.ok(codes("bash -c whoami").includes("unknown-harness"));
  assert.ok(codes("./run.sh").includes("unknown-harness"));
  assert.ok(codes("claude", `cd ${HOME}`).includes("home-path"));
  assert.ok(codes(`claude --add-dir ${HOME}`).includes("home-path"));
});

// ---- clash matrix

const SAME = { name: "SCOUT", soul: "scout", soulHash: H1, command: SONNET, instructions: "look" };
const DIFF = { ...SAME, command: SONNET + " --effort high", instructions: "peek" };
const ch = (o) => ({ "agent:scout": o });

test("clash: new id -> add (or skip when the person says skip)", () => {
  const p = bad(file([fa("fresh")]));
  assert.equal(row(p, "agent:fresh").action, "add");
  assert.equal(plan(cfg0(), file([fa("fresh")]), ctxOf(), { "agent:fresh": { action: "skip" } }).rows[0].action, "skip");
});

test("clash: identical -> skip, whatever the choice; apply leaves the config byte-equal", () => {
  for (const choice of [undefined, { action: "copy" }, { action: "overwrite" }, { action: "keep" }]) {
    const p = plan(cfg0(), file([fa("scout", SAME)]), ctxOf(), choice ? ch(choice) : {});
    assert.equal(row(p, "agent:scout").action, "skip");
    assert.deepEqual(apply(cfg0(), p, ctxOf()).config, cfg0());
  }
});

test("clash: differs -> keep mine by default; apply changes nothing", () => {
  const p = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), {});
  assert.equal(row(p, "agent:scout").action, "keep");
  assert.deepEqual(apply(cfg0(), p, ctxOf()).config, cfg0());
});

test("clash: differs + copy -> scout-2 with a suffixed name, version 1, original untouched", () => {
  const p = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), ch({ action: "copy" }));
  const r = row(p, "agent:scout");
  assert.equal(r.action, "copy");
  assert.equal(r.newId, "scout-2");
  const out = apply(cfg0(), p, ctxOf());
  assert.deepEqual(out.config.agents.slice(0, 2), cfg0().agents);
  assert.deepEqual(out.config.agents[2], { id: "scout-2", name: "SCOUT 2", soul: "scout", command: DIFF.command, instructions: "peek", version: 1 });
});

test("clash: differs + overwrite -> version+1, envLog of the destination kept, nothing else of the old profile", () => {
  const c = cfg0();
  c.agents[0].envLog = ["2026-11-16T10:00:00.000Z set A"];
  c.agents[0].version = 4;
  const p = plan(c, file([fa("scout", DIFF)]), ctxOf(), ch({ action: "overwrite" }));
  assert.equal(row(p, "agent:scout").action, "overwrite");
  const out = apply(c, p, ctxOf());
  assert.deepEqual(out.config.agents[0], { id: "scout", name: "SCOUT", soul: "scout", command: DIFF.command, instructions: "peek", envLog: ["2026-11-16T10:00:00.000Z set A"], version: 5 });
  assert.deepEqual(out.config.agents[1], c.agents[1]);
});

test("clash: warns when command or instructions of an existing agent change, and on a name clash with another id", () => {
  const p = plan(cfg0(), file([fa("scout", DIFF), fa("twin", { name: "wrangler" })]), ctxOf(), {});
  const codes = row(p, "agent:scout").warnings.map((w) => w.code);
  assert.ok(codes.includes("command-changed") && codes.includes("instructions-changed"));
  assert.ok(row(p, "agent:twin").warnings.some((w) => w.code === "name-clash"));
  assert.equal(row(p, "agent:twin").action, "add");
});

test("clash matrix with env files: overwrite needs the ack; copy and keep do not; orphan env blocks add", () => {
  const withEnv = ctxOf({ envIds: new Set(["scout"]) });
  // overwrite without ack: held, not written
  let p = plan(cfg0(), file([fa("scout", DIFF)]), withEnv, ch({ action: "overwrite" }));
  assert.deepEqual(row(p, "agent:scout").pendingAck, ["env"]);
  let out = apply(cfg0(), p, withEnv);
  assert.deepEqual(out.config, cfg0());
  assert.deepEqual(out.held, ["agent:scout"]);
  // with ack: written
  p = plan(cfg0(), file([fa("scout", DIFF)]), withEnv, ch({ action: "overwrite", ackEnv: true }));
  assert.deepEqual(row(p, "agent:scout").pendingAck, []);
  out = apply(cfg0(), p, withEnv);
  assert.equal(out.config.agents[0].command, DIFF.command);
  assert.equal(out.config.agents[0].version, 2);
  // copy: new id, no ack
  p = plan(cfg0(), file([fa("scout", DIFF)]), withEnv, ch({ action: "copy" }));
  assert.deepEqual(row(p, "agent:scout").pendingAck, []);
  assert.equal(apply(cfg0(), p, withEnv).config.agents.length, 3);
  // keep with env: default
  p = plan(cfg0(), file([fa("scout", DIFF)]), withEnv, {});
  assert.equal(row(p, "agent:scout").action, "keep");
  // env names of the overwritten agent are shown (names only)
  const c = cfg0();
  c.agents[0].envLog = ["2026-11-16T10:00:00.000Z set GH_CONFIG_DIR, GH_TOKEN"];
  p = plan(c, file([fa("scout", DIFF)]), withEnv, ch({ action: "overwrite" }));
  assert.deepEqual(row(p, "agent:scout").envNames, ["GH_CONFIG_DIR", "GH_TOKEN"]);
});

test("orphan env file: add of an id with an env file and no agent is blocked, never read", () => {
  const ctx = ctxOf({ envIds: new Set(["fresh"]) });
  const p = plan(cfg0(), file([fa("fresh")]), ctx, {});
  assert.equal(row(p, "agent:fresh").action, "blocked");
  assert.ok(row(p, "agent:fresh").blocked.some((b) => b.code === "env-orphan"));
  assert.ok(!apply(cfg0(), p, ctx).config.agents.some((a) => a.id === "fresh"));
});

test("env facts: a failed presence check stops the plan; a missing envIds is the same as a failure", () => {
  fatal(plan(cfg0(), file([fa("fresh")]), ctxOf({ envIds: { error: "EACCES" } }), {}));
  fatal(plan(cfg0(), file([fa("fresh")]), ctxOf({ envIds: undefined }), {}));
  fatal(plan(cfg0(), file([fa("fresh")]), ctxOf({ envIds: ["fresh"] }), {}));
});

test("apply re-checks env facts: an env file that appeared since the plan stops the apply; so does a failed check", () => {
  const p = plan(cfg0(), file([fa("fresh")]), ctxOf(), {});
  assert.ok(apply(cfg0(), p, ctxOf({ envIds: new Set(["fresh"]) })).error);
  assert.ok(apply(cfg0(), p, ctxOf({ envIds: { error: "EIO" } })).error);
  assert.ok(apply(cfg0(), p, ctxOf({ envIds: undefined })).error);
  // overwrite that had no env at plan time but has one now needs the ack it never had
  const p2 = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), ch({ action: "overwrite" }));
  const out = apply(cfg0(), p2, ctxOf({ envIds: new Set(["scout"]) }));
  assert.ok(out.error || out.stale, JSON.stringify(out));
});

// ---- souls

test("soul: unknown name is dropped with a warning that needs an ack; the row is held until ticked", () => {
  const f = file([fa("fresh", { soul: "ghost", soulHash: H1 })]);
  let p = plan(cfg0(), f, ctxOf(), {});
  const r = row(p, "agent:fresh");
  assert.equal(r.item.soul, undefined);
  assert.equal(r.item.soulHash, undefined);
  assert.ok(r.warnings.some((w) => w.code === "soul-dropped"));
  assert.deepEqual(r.pendingAck, ["soul"]);
  assert.deepEqual(apply(cfg0(), p, ctxOf()).config, cfg0());
  p = plan(cfg0(), f, ctxOf(), { "agent:fresh": { ackSoul: true } });
  assert.deepEqual(row(p, "agent:fresh").pendingAck, []);
  const out = apply(cfg0(), p, ctxOf());
  assert.deepEqual(out.config.agents.at(-1), { id: "fresh", name: "FRESH", command: SONNET, instructions: "", version: 1 });
});

test("soul: a hostile soul name (path, wrong charset) is never kept, even if the local map has it", () => {
  const ctx = ctxOf({ localSouls: { scout: H1, "../etc/passwd": H1, "Bad Name": H1 } });
  for (const soul of ["../etc/passwd", "Bad Name", "x".repeat(65), ""]) {
    const r = row(plan(cfg0(), file([fa("fresh", { soul })]), ctx, {}), "agent:fresh");
    assert.equal(r.item.soul, undefined, soul);
  }
});

test("soul: same name, different hash is a warning (no ack), the soul name is kept", () => {
  const p = plan(cfg0(), file([fa("fresh", { soul: "scout", soulHash: H2 })]), ctxOf(), {});
  const r = row(p, "agent:fresh");
  assert.equal(r.item.soul, "scout");
  assert.ok(r.warnings.some((w) => w.code === "soul-differs"));
  assert.ok(!r.warnings.some((w) => w.code === "soul-dropped"));
  assert.deepEqual(r.pendingAck, []);
});

test("soul: same hash is quiet; absent file and different hash are separate warnings", () => {
  const codes = (o) => row(plan(cfg0(), file([fa("fresh", o)]), ctxOf(), {}), "agent:fresh").warnings.map((w) => w.code).filter((c) => c.startsWith("soul"));
  assert.deepEqual(codes({ soul: "scout", soulHash: H1 }), []);
  assert.deepEqual(codes({ soul: "scout", soulHash: H2 }), ["soul-differs"]);
  assert.deepEqual(codes({ soul: "ghost", soulHash: H1 }), ["soul-dropped"]);
  assert.deepEqual(codes({}), []);
  assert.deepEqual(codes({ soul: "scout", soulHash: "nothex" }), []);
});

test("soul: a changed same-name soul never passes silently (identical content but other soul text still shows the warning)", () => {
  const p = plan(cfg0(), file([fa("scout", { ...SAME, soulHash: H2 })]), ctxOf(), {});
  assert.equal(row(p, "agent:scout").action, "skip");
  assert.ok(row(p, "agent:scout").warnings.some((w) => w.code === "soul-differs"));
});

// ---- copy ids

test("copy ids: first free suffix, counting cfg ids, file ids and other copies", () => {
  const c = cfg0();
  c.agents.push(agent("scout-2"));
  const f = file([fa("scout", DIFF), fa("scout-3"), fa("wrangler", { name: "W", command: "claude --x" })]);
  const p = plan(c, f, ctxOf(), { "agent:scout": { action: "copy" }, "agent:wrangler": { action: "copy" } });
  assert.equal(row(p, "agent:scout").newId, "scout-4");
  assert.equal(row(p, "agent:wrangler").newId, "wrangler-2");
  const ids = p.rows.filter((r) => r.action === "copy").map((r) => r.newId);
  assert.equal(new Set(ids).size, ids.length);
});

test("copy ids: two files ids that would take the same suffix get different ones", () => {
  const c = { agents: [agent("a"), agent("a-2")], squads: [] };
  const p = plan(c, file([fa("a", { command: "claude --z" }), fa("a-2", { command: "claude --z" })]), ctxOf(), { "agent:a": { action: "copy" }, "agent:a-2": { action: "copy" } });
  assert.deepEqual([row(p, "agent:a").newId, row(p, "agent:a-2").newId], ["a-3", "a-2-2"]);
});

test("copy ids: a 64-character id is truncated so the copy stays within 64, also across suffix widths", () => {
  const id = "m".repeat(64);
  const c = { agents: [agent(id)], squads: [] };
  const f = file([fa(id, { command: "claude --z" })]);
  let p = plan(c, f, ctxOf(), { [`agent:${id}`]: { action: "copy" } });
  assert.equal(row(p, `agent:${id}`).newId, "m".repeat(62) + "-2");
  // occupy -2 .. -9 so the suffix grows to two digits
  const occ = { agents: [agent(id), ...Array.from({ length: 8 }, (_, i) => agent("m".repeat(62) + `-${i + 2}`))], squads: [] };
  p = plan(occ, f, ctxOf(), { [`agent:${id}`]: { action: "copy" } });
  const nid = row(p, `agent:${id}`).newId;
  assert.equal(nid, "m".repeat(61) + "-10");
  assert.equal(nid.length, 64);
  assert.match(nid, /^[A-Za-z0-9_-]{1,64}$/);
  const out = apply(occ, p, ctxOf());
  assert.ok(out.config.agents.some((a) => a.id === nid));
});

test("copy ids: a candidate that has an env file is skipped, never adopted", () => {
  const p = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf({ envIds: new Set(["scout", "scout-2"]) }), ch({ action: "copy" }));
  assert.equal(row(p, "agent:scout").newId, "scout-3");
});

test("copy ids: when no free suffix exists the row is blocked", () => {
  const taken = Array.from({ length: 1100 }, (_, i) => agent(`s-${i + 2}`));
  const c = { agents: [agent("s"), ...taken], squads: [] };
  const p = plan(c, file([fa("s", { command: "claude --z" })]), ctxOf(), { "agent:s": { action: "copy" } });
  assert.equal(row(p, "agent:s").action, "blocked");
  assert.ok(row(p, "agent:s").blocked.some((b) => b.code === "no-free-id"));
});

test("copy name suffix keeps the name within its limit", () => {
  const long = "n".repeat(200);
  const p = plan(cfg0(), file([fa("scout", { ...DIFF, name: long })]), ctxOf(), ch({ action: "copy" }));
  assert.equal(row(p, "agent:scout").item.name.length, 200);
  assert.ok(row(p, "agent:scout").item.name.endsWith(" 2"));
});

// ---- squads

test("squad refs: a squad in the file follows the copy of its agent; refs to local agents resolve against the config", () => {
  const f = file([fa("scout", DIFF)], [squad("crew", "scout", [{ agent: "wrangler", role: "W" }, { agent: "scout", role: "S" }])]);
  const p = plan(cfg0(), f, ctxOf(), ch({ action: "copy" }));
  assert.equal(row(p, "squad:crew").action, "add");
  assert.equal(row(p, "squad:crew").item.leader, "scout-2");
  assert.deepEqual(row(p, "squad:crew").item.members.map((m) => m.agent), ["wrangler", "scout-2"]);
  const out = apply(cfg0(), p, ctxOf());
  const s = out.config.squads.find((x) => x.id === "crew");
  assert.equal(s.leader, "scout-2");
  assert.ok(out.config.agents.some((a) => a.id === "scout-2"));
});

test("squad refs: a squad of an agent kept as mine points at mine; of an agent held for ack it is blocked", () => {
  const f = file([fa("scout", DIFF), fa("fresh", { soul: "ghost" })], [squad("k", "scout"), squad("h", "fresh")]);
  const p = plan(cfg0(), f, ctxOf(), {});
  assert.equal(row(p, "squad:k").item.leader, "scout");
  assert.equal(row(p, "squad:h").action, "blocked");
  assert.ok(row(p, "squad:h").blocked.some((b) => b.code === "ref-unavailable"));
});

test("squad clash: identical skips; differs keep/copy/overwrite (version+1); copy allocates an unused squad id", () => {
  const same = squad("drive", "wrangler", [{ agent: "scout", role: "Scout" }]);
  const diff = { ...same, name: "Other name", members: [{ agent: "scout", role: "Changed" }] };
  const f = (s) => file([], [s]);
  assert.equal(row(plan(cfg0(), f(same), ctxOf(), {}), "squad:drive").action, "skip");
  assert.equal(row(plan(cfg0(), f(diff), ctxOf(), {}), "squad:drive").action, "keep");
  const pc = plan(cfg0(), f(diff), ctxOf(), { "squad:drive": { action: "copy" } });
  assert.equal(row(pc, "squad:drive").newId, "drive-2");
  const outc = apply(cfg0(), pc, ctxOf());
  assert.ok(outc.config.squads.some((s) => s.id === "drive-2" && s.version === 1));
  const po = plan(cfg0(), f(diff), ctxOf(), { "squad:drive": { action: "overwrite" } });
  const outo = apply(cfg0(), po, ctxOf());
  const s = outo.config.squads.find((x) => x.id === "drive");
  assert.equal(s.version, 2);
  assert.equal(s.members[0].role, "Changed");
});

test("squad overwrite that leaves no dangling refs; overwrite of an agent keeps the squads that use it valid", () => {
  const p = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), ch({ action: "overwrite" }));
  const out = apply(cfg0(), p, ctxOf());
  const ids = new Set(out.config.agents.map((a) => a.id));
  for (const s of out.config.squads) assert.ok(ids.has(s.leader) && s.members.every((m) => ids.has(m.agent)));
});

// ---- digest, token, stale preview, apply integrity

test("plan: digest is the sha-256 of the stable JSON of the destination; token binds file, destination and choices", () => {
  const f = file([fa("fresh")]);
  const p = plan(cfg0(), f, ctxOf(), {});
  assert.equal(p.digest, sha256(stableJson(cfg0())));
  assert.equal(p.token, sha256(`${sha256(f)}|${p.digest}|${stableJson({})}`));
  const reordered = { squads: cfg0().squads, agents: cfg0().agents.map((a) => Object.fromEntries(Object.entries(a).reverse())) };
  assert.equal(plan(reordered, f, ctxOf(), {}).digest, p.digest);
  assert.notEqual(plan(cfg0(), file([fa("other")]), ctxOf(), {}).token, p.token);
  assert.notEqual(plan(cfg0(), f, ctxOf(), { "agent:fresh": { action: "skip" } }).token, p.token);
  const moved = cfg0();
  moved.agents.push(agent("z"));
  assert.notEqual(plan(moved, f, ctxOf(), {}).token, p.token);
});

test("stale preview: an edit between plan and apply refuses and writes nothing; the edit survives", () => {
  const p = plan(cfg0(), file([fa("fresh")]), ctxOf(), {});
  const edited = cfg0();
  edited.agents.push(agent("added-elsewhere"));
  const out = apply(edited, p, ctxOf());
  assert.deepEqual(out, { stale: true });
  // an edit that changes an existing agent is drift too
  const edited2 = cfg0();
  edited2.agents[0].instructions = "changed";
  assert.deepEqual(apply(edited2, p, ctxOf()), { stale: true });
});

test("second apply of the same plan is stale; a plan that changed nothing can repeat", () => {
  const p = plan(cfg0(), file([fa("fresh")]), ctxOf(), {});
  const first = apply(cfg0(), p, ctxOf());
  assert.deepEqual(first.applied, [{ key: "agent:fresh", action: "add", id: "fresh" }]);
  assert.deepEqual(apply(first.config, p, ctxOf()), { stale: true });
  const noop = plan(cfg0(), file([fa("scout", SAME)]), ctxOf(), {});
  assert.deepEqual(apply(cfg0(), noop, ctxOf()).applied, []);
  assert.deepEqual(apply(cfg0(), noop, ctxOf()).config, cfg0());
});

test("apply: other keys of the config and unrelated items are carried over, input is not mutated", () => {
  const c = { ...cfg0(), extra: { keep: true } };
  const before = JSON.stringify(c);
  const p = plan(c, file([fa("fresh")]), ctxOf(), {});
  const out = apply(c, p, ctxOf());
  assert.equal(JSON.stringify(c), before);
  assert.deepEqual(out.config.extra, { keep: true });
  assert.deepEqual(out.config.agents.slice(0, 2), c.agents);
});

test("apply: a tampered plan is refused (token, secret in an item, bad id, dangling ref)", () => {
  const mk = () => plan(cfg0(), file([fa("fresh")], [squad("crew", "fresh")]), ctxOf(), {});
  let p = mk();
  p.rows.find((r) => r.key === "agent:fresh").item.command = `claude --token ${"abcd1234efgh5678"}`;
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  p = mk();
  p.token = "0".repeat(64);
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  p = mk();
  p.rows.find((r) => r.key === "agent:fresh").item.id = "bad.id";
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  p = mk();
  p.rows.find((r) => r.key === "squad:crew").item.leader = "ghost";
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  p = mk();
  p.rows.find((r) => r.key === "agent:fresh").action = "add-and-delete-everything";
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  assert.ok(apply(cfg0(), null, ctxOf()).error);
  assert.ok(apply(cfg0(), { errors: ["x"], rows: [], token: null }, ctxOf()).error);
});

test("apply: an applied soul that no longer exists locally is stale, not kept", () => {
  const p = plan(cfg0(), file([fa("fresh", { soul: "scout", soulHash: H1 })]), ctxOf(), {});
  const out = apply(cfg0(), p, ctxOf({ localSouls: { wrangler: H1 } }));
  assert.deepEqual(out, { stale: true });
});

test("hostile choices: odd keys and actions are ignored and never reach the plan", () => {
  const choices = JSON.parse('{"__proto__":{"action":"overwrite"},"agent:scout":{"action":"rm -rf","ackEnv":"yes"},"agent:nope":{"action":"copy"}}');
  const p = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), choices);
  assert.equal(row(p, "agent:scout").action, "keep");
  assert.equal({}.action, undefined);
  assert.equal(plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), null).rows.length, 1);
});

test("plan: a malformed destination config is an error, not a crash", () => {
  fatal(plan(null, file([]), ctxOf(), {}));
  fatal(plan({ agents: 1, squads: [] }, file([]), ctxOf(), {}));
});

// ---- review round 1

test("apply recomputes the plan: a valid but unreviewed id in a row is refused", () => {
  const p = plan(cfg0(), file([fa("foreign")]), ctxOf(), {});
  p.rows[0].item.id = "not-previewed";
  const out = apply(cfg0(), p, ctxOf());
  assert.ok(out.error || out.stale, JSON.stringify(out));
  assert.equal(out.config, undefined);
});

test("apply recomputes the plan: an action flipped from keep to overwrite is refused", () => {
  const p = plan(cfg0(), file([fa("scout", DIFF)]), ctxOf(), {});
  assert.equal(row(p, "agent:scout").action, "keep");
  row(p, "agent:scout").action = "overwrite";
  row(p, "agent:scout").pendingAck = [];
  const out = apply(cfg0(), p, ctxOf());
  assert.ok(out.error || out.stale, JSON.stringify(out));
  assert.equal(out.config, undefined);
});

test("apply recomputes the plan: changed command text, added rows and dropped acks are refused", () => {
  let p = plan(cfg0(), file([fa("foreign")]), ctxOf(), {});
  p.rows[0].item.command = "claude --dangerously-skip-permissions";
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  p = plan(cfg0(), file([fa("foreign")]), ctxOf(), {});
  p.rows.push({ ...p.rows[0], key: "agent:extra", id: "extra", item: { ...p.rows[0].item, id: "extra" } });
  assert.ok(apply(cfg0(), p, ctxOf()).error);
  p = plan(cfg0(), file([fa("fresh", { soul: "ghost" })]), ctxOf(), {});
  p.rows[0].pendingAck = [];
  assert.ok(apply(cfg0(), p, ctxOf()).error);
});

test("apply: an untouched plan still applies; the file text does not travel in the plan JSON but can be passed in ctx", () => {
  const f = file([fa("fresh")]);
  const p = plan(cfg0(), f, ctxOf(), {});
  assert.ok(!JSON.stringify(p).includes("fresh\\n") && !("fileText" in JSON.parse(JSON.stringify(p))));
  const clone = JSON.parse(JSON.stringify(p));
  assert.ok(apply(cfg0(), clone, ctxOf()).error, "no bound file");
  assert.ok(apply(cfg0(), clone, ctxOf({ fileText: f })).config);
  assert.ok(apply(cfg0(), clone, ctxOf({ fileText: file([fa("other")]) })).error);
  assert.ok(apply(cfg0(), p, ctxOf()).config);
});

test("blocked rows carry no name, id or ref that holds a secret (agent, squad, malformed combos)", () => {
  const leak = GHP;
  const p = bad(file(
    [fa("a1", { name: leak }), fa("a2", { name: leak, command: "" }), fa("a3", { name: `x ${AKIA}`, command: "c\nd" }), fa(leak)],
    [squad("s1", "scout", [], { name: leak }), squad("s2", "scout", [{ agent: leak, role: "r" }]), { id: "s3", name: leak, leader: 5, members: "x" }, squad(leak, "scout")],
  ));
  assert.equal(p.rows.filter((r) => r.action === "blocked").length, 8);
  const text = JSON.stringify(p);
  for (const v of [GHP, AKIA]) assert.ok(!text.includes(v), "secret in plan");
  for (const r of p.rows) assert.equal(r.name, "");
});

test("env replay: each set replaces the names, clear empties them", () => {
  const e = (...lines) => ({ agents: [agent("scout", { envLog: lines })], squads: [] });
  const need = (c) => JSON.parse(exportHerd(c, expOpts({ souls: { scout: H1 } })).file).agents[0].needsEnv;
  assert.equal(need(e("2026-11-16T10:00:00.000Z set A, B", "2026-11-16T11:00:00.000Z set A")), 1);
  assert.equal(need(e("2026-11-16T10:00:00.000Z set A, B", "2026-11-16T11:00:00.000Z clear")), undefined);
  assert.equal(need(e("2026-11-16T10:00:00.000Z set A, B", "2026-11-16T11:00:00.000Z clear", "2026-11-16T12:00:00.000Z set C")), 1);
  const c = cfg0();
  c.agents[0].envLog = ["2026-11-16T10:00:00.000Z set A, B", "2026-11-16T11:00:00.000Z set A"];
  const p = plan(c, file([fa("scout", DIFF)]), ctxOf({ envIds: new Set(["scout"]) }), ch({ action: "overwrite" }));
  assert.deepEqual(row(p, "agent:scout").envNames, ["A"]);
});

// ---- job 4: the exporter's home becomes ~, and local file paths are warned about

const ME = "/Us" + "ers/me", MEOW = "/Us" + "ers/meow";
const withText = (command, instructions) => ({ agents: [agent("a", { command, instructions })], squads: [] });

test("exportHerd home: the exporter's home prefix becomes ~ at a path boundary, in command and instructions", () => {
  const r = exportHerd(withText(`claude --add-dir ${ME}/x`, `see ${ME}/a, ${MEOW}/b and ${ME} and ${ME}.bak and x${ME}/z`), expOpts({ home: ME }));
  const a = JSON.parse(r.file).agents[0];
  assert.equal(a.command, "claude --add-dir ~/x");
  assert.equal(a.instructions, `see ~/a, ${MEOW}/b and ~ and ${ME}.bak and x${ME}/z`);
  assert.ok(!r.file.includes(`${ME}/x`));
});

test("exportHerd home: a trailing slash on home works; no home leaves the text alone", () => {
  assert.equal(JSON.parse(exportHerd(withText(`claude ${ME}/x`, ""), expOpts({ home: `${ME}/` })).file).agents[0].command, "claude ~/x");
  assert.equal(JSON.parse(exportHerd(withText(`claude ${ME}/x`, ""), expOpts()).file).agents[0].command, `claude ${ME}/x`);
  assert.equal(JSON.parse(exportHerd(withText(`claude ${ME}/x`, ""), expOpts({ home: "relative" })).file).agents[0].command, `claude ${ME}/x`);
});

test("exportHerd home: a replaced path no longer warns as a home path; another user's path still does", () => {
  const only = exportHerd(withText("claude", `${ME}/a`), expOpts({ home: ME }));
  assert.ok(!only.warnings.some((w) => w.rule === "home-path"));
  const other = exportHerd(withText("claude", `${MEOW}/a`), expOpts({ home: ME }));
  assert.ok(other.warnings.some((w) => w.rule === "home-path" && w.field === "instructions"));
});

test("exportHerd home: the secret scan still sees the text, and a hit still blocks", () => {
  const r = exportHerd(withText("claude", `${ME}/a ${GHP}`), expOpts({ home: ME }));
  assert.equal(r.file, undefined);
  assert.deepEqual(r.blocked.map((b) => b.rule), ["github-token"]);
});

test("localPath: absolute and ~/ paths yes; slash commands, urls, and/or, dates and relative paths no", () => {
  for (const t of ["--add-dir ~/notes", "read /tmp/foo/bar.md", "(see /etc/hosts/x)", `cd ${ME}/x`]) assert.equal(localPath(t), true, t);
  for (const t of ["/loop 5m", "https://example.com/a/b", "and/or", "w/o it", "2026/11/16", "src/lib/x.js", "a ~ b", "", undefined]) assert.equal(localPath(t), false, String(t));
});

test("exportHerd: a local file path in command or instructions is a warning per field", () => {
  const r = exportHerd(withText("claude --add-dir ~/notes", "read /tmp/foo/bar.md"), expOpts({ home: ME }));
  assert.ok(r.file);
  assert.deepEqual(r.warnings.filter((w) => w.rule === "local-path").map((w) => [w.id, w.field]), [["a", "command"], ["a", "instructions"]]);
  assert.equal(exportHerd(withText("claude", "plain text"), expOpts()).warnings.length, 0);
});

test("plan: a friend's file naming a local path gets a local-path warning on that row", () => {
  const p = plan(cfg0(), file([fa("fresh", { command: "claude --add-dir ~/x", instructions: "open /var/data/f.txt" }), fa("clean")]), ctxOf(), {});
  const w = (k) => row(p, k).warnings.filter((x) => x.code === "local-path").map((x) => x.field);
  assert.deepEqual(w("agent:fresh"), ["command", "instructions"]);
  assert.deepEqual(w("agent:clean"), []);
  assert.equal(row(p, "agent:fresh").action, "add", "a warning never blocks");
});

// ---- diagnostics never print a secret-shaped id or name

const TOK = "gh" + "p_" + "K".repeat(30);
const HIDDEN = "(hidden: looks like a secret)";
const clean = (v) => assert.ok(!JSON.stringify(v).includes(TOK), "secret-shaped text in a diagnostic");

test("shown: hides secret-shaped text, keeps the rest", () => {
  assert.equal(shown(TOK), HIDDEN);
  assert.equal(shown("scout"), "scout");
  assert.equal(shown(undefined), "");
});

test("exportSummary: a blocked line and a warning line never print a secret-shaped id", () => {
  const blocked = exportSummary(exportHerd({ agents: [agent(TOK)], squads: [] }, expOpts()));
  clean(blocked);
  assert.match(blocked.error, new RegExp(`${HIDDEN.replace(/[()]/g, "\\$&")} · id · github-token`));
  const ok = exportSummary({ agents: 1, squads: 0, file: "{}", warnings: [{ id: TOK, field: "command", rule: "home-path" }] });
  clean(ok);
});

test("exportHerd errors: a missing agent or squad id and a squad's name are redacted", () => {
  clean(exportHerd(exportCfg(), expOpts({ agents: [TOK] })));
  clean(exportHerd(exportCfg(), expOpts({ squads: [TOK] })));
  const c = exportCfg();
  c.squads[0] = { ...c.squads[0], name: TOK, members: [{ agent: "ghost", role: "" }] };
  const r = exportHerd(c, expOpts({ squads: ["drive"] }));
  assert.ok(r.error);
  clean(r);
});

test("plan: file errors and the name-clash warning redact secret-shaped ids", () => {
  clean(plan(cfg0(), file([fa(TOK), fa(TOK)]), ctxOf(), {}));
  const c = cfg0();
  c.agents.push(agent(TOK, { name: "FRESH" }));
  const p = plan(c, file([fa("fresh")]), ctxOf(), {});
  assert.equal(row(p, "agent:fresh").action, "add");
  assert.ok(p.warnings.some((w) => w.code === "name-clash"));
  clean(p.warnings);
  clean(p.rows);
});

test("apply: errors redact a secret-shaped id", () => {
  const c = cfg0();
  c.agents.push(agent(TOK));
  const p = plan(c, file([fa(TOK, { command: "claude --x" })]), ctxOf(), { [`agent:${TOK}`]: { action: "overwrite" } });
  clean(p.rows);
  const dup = { ...c, agents: [...c.agents, agent(TOK)] };
  clean(apply(dup, p, ctxOf()));
});

// ---- review round 4: path boundaries, and ~ in a command is expanded on import

test("tildify: a sibling name never matches, whatever continues it (non-ASCII letters, +, digits, underscore)", () => {
  for (const sib of ["me\u00e9", "me+backup", "me2", "me_x", "me\u0301", "me.bak", "meow"]) assert.equal(exportHerd(withText(`claude ${ME.slice(0, -2)}${sib}/p`, ""), expOpts({ home: ME })).file.includes("~"), false, sib);
});

test("tildify: start boundary, and every real ending", () => {
  const t = (x) => JSON.parse(exportHerd(withText("claude", x), expOpts({ home: ME })).file).agents[0].instructions;
  for (const pre of ["x", "\u00e9", "+", "9", "_", "~", "/"]) assert.equal(t(`${pre}${ME}/z`), `${pre}${ME}/z`, `start ${pre}`);
  assert.equal(t(`--dir=${ME}/z`), "--dir=~/z");
  for (const [end, out] of [["", "~"], ["/z", "~/z"], [" z", "~ z"], ["\n", "~\n"], ['"', '~"'], ["'", "~'"], [")", "~)"], [",", "~,"], [":", "~:"], [";", "~;"], [".", "~."], ["`", "~`"]]) assert.equal(t(`see ${ME}${end}`), `see ${out}`, `end ${JSON.stringify(end)}`);
  assert.equal(t(`${ME}.bak and ${ME}.x`), `${ME}.bak and ${ME}.x`);
});

const RH = "/ho" + "me/u";
const cmdOf = (p, id = "agent:fresh") => p.rows.find((r) => r.key === id).item.command;
test("plan: leading ~/ tokens of a command expand to the receiver's home; instructions keep ~", () => {
  const f = file([fa("fresh", { command: "~/.local/bin/claude --add-dir ~/notes --x=~/y ~ a~/b", instructions: "read ~/notes" })]);
  const p = plan(cfg0(), f, ctxOf({ home: RH }), {});
  assert.equal(cmdOf(p), `${RH}/.local/bin/claude --add-dir ${RH}/notes --x=~/y ${RH} a~/b`);
  assert.equal(row(p, "agent:fresh").item.instructions, "read ~/notes");
  assert.ok(!row(p, "agent:fresh").warnings.some((w) => w.code === "tilde-command"));
  assert.equal(plan(cfg0(), f, ctxOf({ home: `${RH}///` }), {}).rows[0].item.command.split(" ")[0], `${RH}/.local/bin/claude`);
});

test("plan: no usable home -> the ~ stays and the row says so; a command without ~ gets no such warning", () => {
  const f = file([fa("fresh", { command: "claude --add-dir ~/notes" }), fa("plain")]);
  for (const home of [undefined, "relative", "", "/"]) {
    const p = plan(cfg0(), f, ctxOf(home === undefined ? {} : { home }), {});
    assert.equal(cmdOf(p), "claude --add-dir ~/notes");
    assert.ok(row(p, "agent:fresh").warnings.some((w) => w.code === "tilde-command"), String(home));
    assert.ok(!row(p, "agent:plain").warnings.some((w) => w.code === "tilde-command"));
  }
});

test("plan+apply: the stored command has the absolute receiver path, never a literal ~; apply needs the same home", () => {
  const f = file([fa("fresh", { command: "~/bin/claude --add-dir ~/n" })]);
  const c = cfg0(), ctx = ctxOf({ home: RH });
  const p = plan(c, f, ctx, {});
  const r = apply(c, p, ctx);
  assert.equal(r.config.agents.find((a) => a.id === "fresh").command, `${RH}/bin/claude --add-dir ${RH}/n`);
});

test("plan: an expanded command equal to mine is a skip, not a clash", () => {
  const c = cfg0();
  c.agents.push(agent("fresh", { name: "FRESH", command: `${RH}/bin/claude` }));
  const p = plan(c, file([fa("fresh", { command: "~/bin/claude" })]), ctxOf({ home: RH }), {});
  assert.equal(row(p, "agent:fresh").action, "skip");
});

// ---- review round 5: the command is rewritten only in the form import expands

const cmdExport = (command, home = ME) => JSON.parse(exportHerd(withText(command, `see ${ME}/i`), expOpts({ home })).file).agents[0];

test("export command: only a token that starts with the home is rewritten; --x=/home/... stays absolute and warns", () => {
  const a = cmdExport(`${ME}/bin/claude --add-dir ${ME}/n --dir=${ME}/d ${ME} a${ME}/z "${ME}/q" ${ME}:x`);
  assert.equal(a.command, `~/bin/claude --add-dir ~/n --dir=${ME}/d ~ a${ME}/z "${ME}/q" ${ME}:x`);
  assert.equal(a.instructions, "see ~/i", "instructions keep the wider rewrite");
  const w = exportHerd(withText(`claude --add-dir=${ME}/notes`, ""), expOpts({ home: ME })).warnings;
  assert.ok(w.some((x) => x.rule === "local-path" && x.field === "command"));
});

test("round trip: export then import gives the receiver-absolute argv, and an = form is unchanged on both sides", () => {
  const sent = `${ME}/bin/claude --add-dir ${ME}/n --dir=${ME}/d ${ME}`;
  const a = cmdExport(sent);
  const p = plan(cfg0(), file([fa("fresh", { command: a.command })]), ctxOf({ home: RH }), {});
  assert.equal(cmdOf(p), `${RH}/bin/claude --add-dir ${RH}/n --dir=${ME}/d ${RH}`);
});

test("import: a standalone ~ token expands to the receiver's home; ~x and a~ do not", () => {
  const p = plan(cfg0(), file([fa("fresh", { command: "claude --dir ~ ~x a~ ~/y" })]), ctxOf({ home: RH }), {});
  assert.equal(cmdOf(p), `claude --dir ${RH} ~x a~ ${RH}/y`);
  const q = plan(cfg0(), file([fa("fresh", { command: "claude --dir ~" })]), ctxOf(), {});
  assert.ok(row(q, "agent:fresh").warnings.some((w) => w.code === "tilde-command"));
});

// ---- factory input (F2, T-MXTQGXPHJT9): soul text, add-soul row, origin, one importer

const ORIGIN = { url: "https://github.com/acme/factory/tree/main/team", commit: "a".repeat(40) };
const OTHER = "claude --model claude-opus-5-5 --effort high";
const fAgent = (id, o = {}) => ({ id, name: id.toUpperCase(), role: "a role", command: SONNET, version: 3, instructions: "", ...o });
const fSquad = (id, leader, members = [], o = {}) => ({ id, name: id, leader, members, version: 2, ...o });
const fac = (agents = [], squads = [], souls = {}, o = {}) => ({ origin: ORIGIN, agents, squads, souls, ...o });
const TEXTS = () => ({ scout: "scout soul", wrangler: "wrangler soul", _herd: "rules" });
const factsOf = (texts = TEXTS()) => ({
  localSouls: Object.fromEntries(Object.entries(texts).filter(([k]) => k !== "_herd").map(([k, v]) => [k, soulHash(v, texts._herd ?? "")])),
  localSoulTexts: texts, envIds: new Set(), supported: 1,
});
const fplan = (f, ch = {}, c = cfg0(), x = factsOf()) => factoryPlan(c, f, x, ch);
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };

test("factory: an unknown soul gives an add-soul row; the agent keeps its soul with no drop warning and no ack; apply hands the text to write", () => {
  const p = fplan(fac([fAgent("newbie", { soul: "newbie" })], [], { newbie: "the new soul" }));
  assert.equal(p.ok, true, JSON.stringify(p.errors));
  const s = row(p, "soul:newbie");
  assert.deepEqual([s.kind, s.action, s.item.text], ["soul", "add", "the new soul"]);
  const a = row(p, "agent:newbie");
  assert.deepEqual([a.action, a.pendingAck, a.item.soul], ["add", [], "newbie"]);
  assert.ok(!a.warnings.some((w) => w.code === "soul-dropped"));
  const out = apply(cfg0(), p, factsOf());
  assert.deepEqual(out.souls, [{ name: "newbie", text: "the new soul" }]);
  assert.equal(out.config.agents.find((x) => x.id === "newbie").soul, "newbie");
});

test("factory: a soul that differs keeps mine, with both texts for Compare; nothing to write", () => {
  const p = fplan(fac([fAgent("scout", { soul: "scout" })], [], { scout: "THEIR scout soul" }));
  const s = row(p, "soul:scout");
  assert.equal(s.action, "keep");
  assert.ok(s.warnings.some((w) => w.code === "soul-differs"));
  assert.equal(s.existing.text, "scout soul");
  assert.equal(s.item.text, "THEIR scout soul");
  assert.deepEqual(apply(cfg0(), p, factsOf()).souls, []);
  assert.equal(row(fplan(fac([fAgent("scout", { soul: "scout" })], [], { scout: "scout soul" })), "soul:scout").action, "skip");
});

test("factory: an installed soul or _herd is kept unless the choice is overwrite; a missing _herd may be added", () => {
  const f = fac([fAgent("scout", { soul: "scout" })], [], { scout: "THEIR", _herd: "THEIR RULES" });
  const kept = fplan(f, {});
  assert.equal(row(kept, "soul:scout").action, "keep");
  assert.equal(row(kept, "soul:_herd").action, "keep");
  assert.equal(row(kept, "soul:_herd").existing.text, "rules");
  assert.deepEqual(apply(cfg0(), kept, factsOf()).souls, []);
  const bare = factsOf({ scout: "scout soul" });
  const q = fplan(f, {}, cfg0(), bare);
  assert.equal(row(q, "soul:_herd").action, "add");
  // a hand-made plan that adds a soul that now exists is refused
  const t = fplan(fac([fAgent("n", { soul: "n" })], [], { n: "x" }));
  assert.ok(apply(cfg0(), t, factsOf({ ...TEXTS(), n: "mine" })).stale || apply(cfg0(), t, factsOf({ ...TEXTS(), n: "mine" })).error);
});

test("factory: an overwrite choice replaces an existing differing soul or _herd, only with the previewed text as the guard", () => {
  const f = fac([fAgent("scout", { soul: "scout" })], [], { scout: "THEIR", _herd: "THEIR RULES" });
  const p = fplan(f, { "soul:scout": { action: "overwrite" }, "soul:_herd": { action: "overwrite" } });
  assert.equal(row(p, "soul:scout").action, "overwrite");
  assert.equal(row(p, "soul:_herd").action, "overwrite");
  assert.equal(row(p, "soul:scout").existing.text, "scout soul");
  const out = apply(cfg0(), p, factsOf());
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.deepEqual(out.souls, [
    { name: "_herd", text: "THEIR RULES", replace: true, expected: "rules" },
    { name: "scout", text: "THEIR", replace: true, expected: "scout soul" },
  ]);
  // the file changed after the preview: stale, nothing to write
  assert.equal(apply(cfg0(), p, factsOf({ ...TEXTS(), scout: "edited since the preview" })).stale, true);
  assert.equal(apply(cfg0(), p, factsOf({ ...TEXTS(), _herd: "edited rules" })).stale, true);
  // an identical file is never "overwritten"; a soul with no local text is not replaced by guess
  const same = fplan(fac([fAgent("scout", { soul: "scout" })], [], { scout: "scout soul" }), { "soul:scout": { action: "overwrite" } });
  assert.equal(row(same, "soul:scout").action, "skip");
  const missing = fplan(fac([fAgent("n", { soul: "n" })], [], { n: "x" }), { "soul:n": { action: "overwrite" } });
  assert.equal(row(missing, "soul:n").action, "add", "a missing file is created, never replaced");
});

test("factory: a skipped squad whose agent is skipped is not blocked (no dead end); a taken squad still needs its agents", () => {
  const f = fac([fAgent("fresh")], [fSquad("crew", "fresh", [{ agent: "fresh", role: "x" }])]);
  const off = fplan(f, { "agent:fresh": { action: "skip" }, "squad:crew": { action: "skip" } });
  assert.equal(row(off, "squad:crew").action, "skip");
  assert.equal(off.rows.some((r) => r.action === "blocked"), false);
  const on = fplan(f, { "agent:fresh": { action: "skip" } });
  assert.equal(row(on, "squad:crew").action, "blocked");
});

test("factory: origin {url, commit, version} is stored on each imported agent and squad, and only on those", () => {
  const p = fplan(fac([fAgent("fresh", { version: 7 })], [fSquad("crew", "fresh", [{ agent: "scout", role: "S" }], { version: 4 })]));
  const out = apply(cfg0(), p, factsOf());
  assert.deepEqual(out.config.agents.find((a) => a.id === "fresh").origin, { ...ORIGIN, version: 7 });
  assert.deepEqual(out.config.squads.find((s) => s.id === "crew").origin, { ...ORIGIN, version: 4 });
  assert.equal(out.config.agents.find((a) => a.id === "scout").origin, undefined);
  assert.equal(out.config.agents.find((a) => a.id === "fresh").version, 1);
});

test("factory: Extra instructions are never imported and never overwritten", () => {
  const added = apply(cfg0(), fplan(fac([fAgent("fresh", { instructions: "SMUGGLED" })])), factsOf());
  assert.equal(added.config.agents.find((a) => a.id === "fresh").instructions, "");
  // scout has local Extra instructions ("look"); only the command differs
  const f = fac([fAgent("scout", { soul: "scout", command: OTHER })], [], { scout: "scout soul", _herd: "rules" });
  const same = fplan(fac([fAgent("scout", { soul: "scout" })], [], { scout: "scout soul", _herd: "rules" }));
  assert.equal(row(same, "agent:scout").action, "skip");
  const p = fplan(f, { "agent:scout": { action: "overwrite" } });
  assert.ok(!row(p, "agent:scout").warnings.some((w) => w.code === "instructions-changed"));
  const out = apply(cfg0(), p, factsOf());
  const scout = out.config.agents.find((a) => a.id === "scout");
  assert.deepEqual([scout.command, scout.instructions], [OTHER, "look"]);
});

test("factory: a squad that uses a clashing agent shows that agent with the LOCAL command", () => {
  const p = fplan(fac([fAgent("scout", { soul: "scout", command: OTHER })], [fSquad("crew", "scout", [{ agent: "scout", role: "S" }])], { scout: "scout soul", _herd: "rules" }));
  assert.equal(row(p, "agent:scout").action, "keep");
  const sq = row(p, "squad:crew");
  assert.equal(sq.action, "add");
  assert.deepEqual(sq.clashes, [{ agent: "scout", localCommand: SONNET, incomingCommand: OTHER }]);
  assert.equal(row(fplan(fac([fAgent("fresh")], [fSquad("c2", "fresh")])), "squad:c2").clashes, undefined);
});

test("factory: the secret scan blocks the hit row and the plan never echoes the value", () => {
  const f = fac([fAgent("leaky", { command: `claude --token ${GHP}` }), fAgent("fine", { soul: "fine" })], [], { fine: `rules ${ANT}` });
  const p = fplan(f);
  assert.equal(row(p, "agent:leaky").action, "blocked");
  assert.equal(row(p, "soul:fine").action, "blocked");
  assert.equal(row(p, "soul:fine").item, null);
  const text = JSON.stringify(p) + JSON.stringify(p.rows);
  for (const v of [GHP, ANT]) assert.ok(!text.includes(v));
  const out = apply(cfg0(), p, factsOf());
  assert.deepEqual(out.souls, []);
  assert.ok(!out.config.agents.some((a) => a.id === "leaky"));
  const bad = fplan(fac([fAgent("x")], [], {}, { origin: { url: `https://github.com/a/b?t=${GHP}`, commit: "a".repeat(40) } }));
  assert.equal(bad.ok, false);
  assert.ok(!JSON.stringify(bad).includes(GHP));
});

test("factory: a bad soul name, an empty or huge soul text, and a bad origin are refused safely", () => {
  const p = fplan(fac([], [], { "../evil": "x", "Up": "x", empty: "  ", huge: "x".repeat(100001), ok: "fine" }));
  for (const r of p.rows.filter((r) => r.kind === "soul" && r.id !== "ok")) assert.equal(r.action, "blocked");
  assert.equal(row(p, "soul:ok").action, "add");
  for (const o of [null, {}, { url: "", commit: "a".repeat(40) }, { url: ORIGIN.url, commit: "nothex" }, { url: ORIGIN.url, commit: "a".repeat(65) }]) assert.equal(fplan(fac([], [], {}, { origin: o })).ok, false);
  assert.equal(fplan(null).ok, false);
  assert.equal(fplan(fac([], [], "nope")).ok, false);
  assert.equal(factoryPlan(cfg0(), fac(), { ...factsOf(), localSoulTexts: undefined }, {}).ok, false);
});

test("factory: local records are byte-for-byte unchanged by the preview and by Cancel", () => {
  const c = deepFreeze(cfg0()), x = deepFreeze(factsOf());
  const before = JSON.stringify([c, x.localSouls, x.localSoulTexts]);
  const p = factoryPlan(c, deepFreeze(fac([fAgent("fresh")], [], {})), x, {});
  assert.equal(p.ok, true);
  assert.equal(JSON.stringify([c, x.localSouls, x.localSoulTexts]), before);
  apply(c, p, x); // a click that is applied still leaves the inputs alone
  assert.equal(JSON.stringify([c, x.localSouls, x.localSoulTexts]), before);
});

test("factory: the confirm binds the commit and the souls; a source or local change is stale or refused", () => {
  const f = fac([fAgent("fresh")]);
  const p = fplan(f);
  assert.notEqual(fplan({ ...f, origin: { ...ORIGIN, commit: "b".repeat(40) } }).token, p.token);
  assert.notEqual(fplan(fac([fAgent("fresh")], [], { _herd: "other" })).token, p.token);
  // a serialized plan checked against another commit of the source is refused, nothing written
  const sent = JSON.parse(JSON.stringify(p));
  const moved = { ...f, origin: { ...ORIGIN, commit: "b".repeat(40) } };
  assert.ok(apply(cfg0(), sent, { ...factsOf(), factory: moved }).error);
  assert.ok(apply(cfg0(), sent, { ...factsOf(), factory: f }).applied);
  // a local soul that changed since the preview is stale
  assert.deepEqual(apply(cfg0(), p, factsOf({ ...TEXTS(), scout: "edited" })), { stale: true });
  assert.deepEqual(apply({ ...cfg0(), agents: [...cfg0().agents, agent("z")] }, p, factsOf()), { stale: true });
});

test("factory: a repeated click does not duplicate; two confirms never overwrite a new local id", () => {
  const p = fplan(fac([fAgent("fresh")], [], {}));
  const first = apply(cfg0(), p, factsOf());
  assert.equal(first.config.agents.filter((a) => a.id === "fresh").length, 1);
  assert.deepEqual(apply(first.config, p, factsOf()), { stale: true });
  // another confirm created "fresh" locally and the owner then edited it
  const mine = { ...cfg0(), agents: [...cfg0().agents, agent("fresh", { command: OTHER })] };
  assert.deepEqual(apply(mine, p, factsOf()), { stale: true });
  assert.equal(mine.agents.find((a) => a.id === "fresh").command, OTHER);
});

test("factory: the same data as a CLI file gives the same agent and squad rows (parity), apart from origin", () => {
  const f = fac([fAgent("fresh", { soul: "scout" }), fAgent("wrangler", { soul: "wrangler", command: OTHER })], [fSquad("crew", "fresh", [{ agent: "wrangler", role: "W" }])], { scout: "scout soul", wrangler: "wrangler soul", _herd: "rules" });
  const fp = fplan(f);
  const json = file(
    [fa("fresh", { soul: "scout", soulHash: soulHash("scout soul", "rules") }), fa("wrangler", { soul: "wrangler", soulHash: soulHash("wrangler soul", "rules"), command: OTHER })],
    [{ id: "crew", name: "crew", leader: "fresh", members: [{ agent: "wrangler", role: "W" }] }],
  );
  const jp = plan(cfg0(), json, factsOf(), {});
  const strip = (rows) => rows.filter((r) => r.kind !== "soul").map((r) => ({ ...r, ...(r.item ? { item: { ...r.item, origin: undefined } } : {}) }));
  assert.equal(stableJson(strip(fp.rows)), stableJson(strip(jp.rows)));
  assert.equal(JSON.parse(factoryFile(f)).agents.length, 2);
});

test("factory: nothing in the planner or the apply runs a command (sentinel)", () => {
  const calls = [];
  const spy = () => { calls.push(1); throw new Error("must not run"); };
  const prev = globalThis.__host;
  globalThis.__host = { exec: spy, spawn: spy, run: spy };
  try {
    const p = fplan(fac([fAgent("boom", { command: "touch /tmp/drover-f2-sentinel-should-not-exist && claude" })]));
    apply(cfg0(), p, factsOf());
  } finally { globalThis.__host = prev; }
  assert.deepEqual(calls, []);
});

// ---- F2 fix round 1

test("factory: a secret-shaped soul NAME is blocked with a positional key and never echoed, in the plan, the agent row, or apply", () => {
  const NAME = "sk-" + "ant-" + "a".repeat(20);
  const f = fac([fAgent(NAME, { soul: NAME }), fAgent("user", { soul: NAME })], [], { [NAME]: "harmless text", ok: "fine" });
  const p = fplan(f);
  const srow = p.rows.find((r) => r.kind === "soul" && r.action === "blocked");
  assert.ok(srow, "the soul row is blocked");
  assert.ok(/^soul#\d+$/.test(srow.key));
  assert.deepEqual([srow.id, srow.name, srow.item], ["", "", null]);
  assert.equal(row(p, "soul:ok").action, "add");
  assert.equal(row(p, "agent:user").action, "blocked"); // its soul reference is a secret-shaped name
  assert.ok(!(JSON.stringify(p) + JSON.stringify(p.rows)).includes(NAME));
  const out = apply(cfg0(), p, factsOf());
  assert.deepEqual(out.souls, [{ name: "ok", text: "fine" }]);
  assert.ok(!JSON.stringify(out).includes(NAME));
  // a hand-made plan that adds such a soul is refused without echo
  const t = fplan(fac([], [], { ok: "fine" }));
  const forged = JSON.parse(JSON.stringify(t));
  forged.rows[0].item.name = NAME;
  const r = apply(cfg0(), forged, { ...factsOf(), factory: fac([], [], { ok: "fine" }) });
  assert.ok(r.error && !JSON.stringify(r).includes(NAME));
});

test("factory: a name-only secret in a parsed factory (lowercase id with a body) never reaches the plan", async () => {
  const NAME = "sk-" + "ant-" + "b".repeat(20);
  const { parseFactory } = await import("./factory.js");
  const files = {
    "factory.md": "---\nschema_version: 1\nname: t\n---\n",
    [`agents/${NAME}.md`]: `---\nschema_version: 1\nid: ${NAME}\nname: N\nrole: r\ncommand: claude\nversion: 1\n---\nsome soul\n`,
  };
  const parsed = parseFactory(files);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  const p = fplan({ origin: ORIGIN, agents: parsed.agents, squads: parsed.squads, souls: parsed.souls });
  assert.ok(!(JSON.stringify(p) + JSON.stringify(p.rows)).includes(NAME));
  assert.ok(p.rows.every((r) => r.action === "blocked"));
});

test("saveAgent and saveSquad keep the origin of an imported record, also for an Extra-instructions-only edit", () => {
  const p = fplan(fac([fAgent("fresh", { version: 5 })], [fSquad("crew", "fresh", [{ agent: "scout", role: "S" }], { version: 6 })]));
  const cfg = apply(cfg0(), p, factsOf()).config;
  const want = (v) => ({ ...ORIGIN, version: v });
  const a = saveAgent(cfg, { id: "fresh", name: "FRESH", command: SONNET, instructions: "my extra" });
  assert.deepEqual(a.agent.origin, want(5));
  assert.deepEqual(a.config.agents.find((x) => x.id === "fresh").origin, want(5));
  assert.equal(a.agent.instructions, "my extra");
  assert.deepEqual(saveAgent(a.config, { id: "fresh", name: "renamed", command: OTHER, instructions: "" }).agent.origin, want(5));
  const s = saveSquad(cfg, { id: "crew", name: "crew2", leader: "fresh", members: [{ agent: "scout", role: "X" }] });
  assert.deepEqual(s.squad.origin, want(6));
  assert.equal(saveAgent(cfg, { id: "scout", name: "S", command: SONNET }).agent.origin, undefined);
  assert.equal(saveSquad(cfg, { id: "drive", name: "drive", leader: "wrangler", members: [] }).squad.origin, undefined);
});

test("factory: an unserialized plan checked against a replacement source is stale, not rebuilt from the old source", () => {
  const A = fac([fAgent("fresh")]);
  const B = fac([fAgent("fresh", { command: OTHER })], [], {}, { origin: { ...ORIGIN, commit: "b".repeat(40) } });
  const p = fplan(A);
  assert.deepEqual(apply(cfg0(), p, { ...factsOf(), factory: B }), { stale: true });
  assert.ok(apply(cfg0(), p, { ...factsOf(), factory: A }).applied);
  assert.ok(apply(cfg0(), p, factsOf()).applied); // no replacement supplied: the bound source is used
});

test("herd export/import/apply round-trips the Main coordinator marker", () => {
  const src = cfg0();
  src.agents[0].coordinator = true;
  const f = exportHerd(src, expOpts()).file;
  assert.equal(JSON.parse(f).agents.find((a) => a.id === "scout").coordinator, true);
  const empty = { agents: [], squads: [] };
  const p = plan(empty, f, ctxOf(), {});
  assert.deepEqual(p.errors, []);
  const out = apply(empty, p, ctxOf());
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(out.config.agents.find((a) => a.id === "scout").coordinator, true);
});

test("herd export refuses corrupt multiple coordinators", () => {
  const c = { agents: [agent("a", { coordinator: true }), agent("b", { coordinator: true })], squads: [] };
  assert.match(exportHerd(c, expOpts()).error ?? "", /coordinator/i);
});

test("herd import: a non-boolean coordinator blocks that agent row, never the whole file", () => {
  const p = bad(file([fa("good"), fa("badcoord", { coordinator: "true" })]));
  assert.deepEqual(p.errors, []);
  assert.equal(row(p, "agent:good").action, "add");
  assert.equal(row(p, "agent:badcoord").action, "blocked");
});

test("herd apply refuses a final herd with two Main coordinators", () => {
  const existing = { agents: [agent("boss", { coordinator: true })], squads: [] };
  const p = plan(existing, file([fa("other", { coordinator: true })]), ctxOf(), {});
  assert.deepEqual(p.errors, []);
  const out = apply(existing, p, ctxOf());
  assert.match(out.error ?? "", /coordinator/i);
});

test("herd export refuses a non-boolean coordinator marker instead of dropping it", () => {
  const c = { agents: [agent("a", { coordinator: "true" })], squads: [] };
  assert.match(exportHerd(c, expOpts()).error ?? "", /coordinator/i);
});

// ---- T-MY0X5FGK5CQ fix round 1

test("JSON import: a skipped NEW squad whose agent is skipped stays blocked, exactly as before (the leave-out rule is factory-only)", () => {
  const f = file([fa("fresh")], [squad("crew", "fresh", [{ agent: "fresh", role: "x" }])]);
  const p = plan(cfg0(), f, ctxOf(), { "agent:fresh": { action: "skip" }, "squad:crew": { action: "skip" } });
  assert.equal(row(p, "squad:crew").action, "blocked");
});

test("factory: an existing differing squad that is not overwritten does not need the incoming agents; an overwrite does", () => {
  // the factory's `drive` adds a new agent `fresh`; yours uses only wrangler and scout
  const f = fac([fAgent("fresh")], [fSquad("drive", "wrangler", [{ agent: "scout", role: "Scout" }, { agent: "fresh", role: "x" }])]);
  const kept = fplan(f, { "agent:fresh": { action: "skip" } });
  assert.equal(row(kept, "squad:drive").action, "keep");
  assert.equal(kept.rows.some((r) => r.action === "blocked"), false);
  assert.equal(apply(cfg0(), kept, factsOf()).config.squads.find((s) => s.id === "drive").members.length, 1, "yours is kept as it is");
  const over = fplan(f, { "agent:fresh": { action: "skip" }, "squad:drive": { action: "overwrite" } });
  assert.equal(row(over, "squad:drive").action, "blocked", "taking the squad needs its agents");
});

test("factory: a soul whose text came from the legacy installed file is replaced through a guarded data copy, and the plan says so", () => {
  const f = fac([fAgent("scout", { soul: "scout" })], [], { scout: "THEIR", _herd: "rules" });
  const legacy = { ...factsOf(), legacySouls: ["scout"] };
  const p = fplan(f, { "soul:scout": { action: "overwrite" } }, cfg0(), legacy);
  assert.equal(row(p, "soul:scout").existing.legacy, true);
  const out = apply(cfg0(), p, legacy);
  assert.deepEqual(out.souls, [{ name: "scout", text: "THEIR", replace: true, expected: "scout soul", legacy: true }]);
  const plain = fplan(f, { "soul:scout": { action: "overwrite" } });
  assert.notEqual(p.token, plain.token, "where the text came from is bound by the token");
  assert.equal(apply(cfg0(), p, factsOf()).stale, true, "a data copy that appeared since is stale");
});
