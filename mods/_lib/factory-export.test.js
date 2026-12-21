import { test, after } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { factoryTree } from "./factory-export.js";
import { parseFactory } from "./factory.js";
import { scanSecrets } from "./herd-export.js";
import { runtimePrivateWords, wholeWord } from "../_test/private-words.js";

// F4 (T-MXTQGYNSN5X): `drover agents export --factory` and the factory/ folder. Secret-shaped fixtures are built from parts.
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const soulsDir = path.join(root, "mods/drover-agents/souls");
const factoryDir = path.join(root, "factory");
const U = "/Users" + "/"; // home fixtures are built from parts: the repo-wide home-path scan reads this file too
const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";

const walk = (dir, base = dir, out = {}) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out[path.relative(base, p).split(path.sep).join("/")] = fs.readFileSync(p, "utf8");
  }
  return out;
};
// The tracked factory/ tree is the one explicit starter source. Tests parse it back instead of importing defaults from runtime code.
const sourceFiles = walk(factoryDir);
const source = parseFactory(sourceFiles);
if (!source.ok) throw new Error(`factory/ does not parse: ${JSON.stringify(source.errors)}`);
const readSouls = () => structuredClone(source.souls);
const defaults = () => ({ agents: structuredClone(source.agents), squads: structuredClone(source.squads) });
const generate = (cfg = defaults(), opts = {}) => factoryTree(cfg, { souls: readSouls(), name: source.factory.name, description: source.factory.description, ...opts });
// CLI factory-export fixtures read runtime-style soul files. They are a copy of the factory source, not a bundled mod copy.
const cliSoulsDir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-cli-souls-"));
for (const [name, text] of Object.entries(source.souls)) fs.writeFileSync(path.join(cliSoulsDir, `${name}.md`), text);
after(() => fs.rmSync(cliSoulsDir, { recursive: true, force: true }));

test("the generator turns today's herd into a tree the F1 parser accepts: 13 agents, 5 squads, factory.md, _herd.md", () => {
  const r = generate();
  assert.equal(r.ok, true, JSON.stringify(r));
  const paths = Object.keys(r.files).sort();
  assert.equal(paths.filter((p) => /^agents\/(?!_herd)/.test(p)).length, 13);
  assert.equal(paths.filter((p) => p.startsWith("squads/")).length, 5);
  assert.ok(paths.includes("factory.md") && paths.includes("agents/_herd.md"));
  const parsed = parseFactory(r.files);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.deepEqual(parsed.count, { agents: 13, squads: 5 });
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.ignored, []);
});

test("the parsed factory keeps the tracked meaning: commands, souls, leaders, members, soul texts", () => {
  const parsed = parseFactory(generate().files);
  for (const a of source.agents) {
    const got = parsed.agents.find((x) => x.id === a.id);
    assert.equal(got.name, a.name);
    assert.equal(got.command, a.command);
    assert.equal(got.soul, a.soul);
    assert.equal(got.version, a.version);
  }
  for (const s of source.squads) {
    const got = parsed.squads.find((x) => x.id === s.id);
    assert.deepEqual({ ...got, description: undefined }, { ...s, description: undefined });
  }
  const scoping = source.squads.find((s) => s.id === "scoping");
  assert.equal(scoping.leader, "pm");
  assert.deepEqual(scoping.members.map((m) => m.agent), ["architect", "qa", "security", "writer", "scout"]);
  assert.equal(source.agents.find((a) => a.id === "wrangler-2").command, "codex --no-daemon --model gpt-6.1-sol -c model_reasoning_effort=medium");
  for (const name of Object.keys(source.souls)) assert.equal(parsed.souls[name], source.souls[name].replace(/\r\n/g, "\n"), name);
});

test("export, import and export again keep the same bytes", () => {
  const first = generate();
  const parsed = parseFactory(first.files);
  const again = factoryTree({ agents: parsed.agents, squads: parsed.squads }, { souls: parsed.souls, name: parsed.factory.name, description: parsed.factory.description });
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual(again.files, first.files);
});

test("factory/ in this repo is exactly the generator output (no hand copy, no stale file)", () => {
  assert.ok(fs.existsSync(factoryDir), "factory/ is missing");
  assert.deepEqual(walk(factoryDir), generate().files);
});

test("mods/drover-agents ships no bundled souls: factory/ is the only source", () => {
  assert.equal(fs.existsSync(soulsDir), false);
});

test("a secret in a command, a name or a soul text blocks the export and the message never shows it", () => {
  const cfg = defaults();
  cfg.agents[1].command += ` --token ${GHP}`;
  let r = generate(cfg);
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r).includes(GHP));
  const cfg2 = defaults();
  cfg2.squads[0].members[0].role = `key ${GHP}`;
  assert.equal(generate(cfg2).ok, false);
  r = generate(defaults(), { souls: { ...readSouls(), wrangler: `# Soul\n\nuse ${GHP}\n` } });
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r).includes(GHP));
  r = generate(defaults(), { souls: { ...readSouls(), _herd: `rules ${GHP}` } });
  assert.equal(r.ok, false);
});

test("the exporter's home folder becomes ~; another home path blocks", () => {
  const cfg = defaults();
  cfg.agents.find((a) => a.id === "drover").command = `${U}alice/bin/claude --model x`;
  const souls = { ...readSouls(), drover: `# Soul: Drover (the coordinator)\n\nsee ${U}alice/notes/a.md\n` };
  const r = generate(cfg, { home: `${U}alice`, souls });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.files["agents/drover.md"], /command: "~\/bin\/claude --model x"/);
  assert.match(r.files["agents/drover.md"], /see ~\/notes\/a\.md/);
  assert.ok(!/alice/.test(JSON.stringify(r.files)));
  cfg.agents.find((a) => a.id === "wrangler").command = `${U}bob/bin/claude`;
  assert.equal(generate(cfg, { home: `${U}alice` }).ok, false);
});

test("a squad whose leader is not an agent, or a soul with no agent, is an error, not a partial tree", () => {
  const cfg = defaults();
  cfg.squads[0].leader = "nobody";
  const r = generate(cfg);
  assert.equal(r.ok, false);
  assert.equal(r.files, undefined);
  const cfg2 = defaults();
  cfg2.agents[2].soul = "ghost";
  assert.equal(generate(cfg2).ok, false);
});

test("quoting: a command or role with quotes, backslashes and # survives a round trip", () => {
  const cfg = defaults();
  cfg.agents.find((a) => a.id === "claude").command = 'claude --append-system-prompt "say \\"hi\\" # now: ok"';
  cfg.squads.find((s) => s.id === "dev-review").members[0].role = 'Reviewer: "strict" \\ # one';
  const r = generate(cfg);
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = parseFactory(r.files);
  assert.equal(p.ok, true, JSON.stringify(p.errors));
  assert.equal(p.agents.find((a) => a.id === "claude").command, cfg.agents.find((a) => a.id === "claude").command);
  assert.equal(p.squads.find((s) => s.id === "dev-review").members[0].role, cfg.squads.find((s) => s.id === "dev-review").members[0].role);
});

test("no owner name, machine name, email, token, home path or env value in factory/", () => {
  const text = Object.entries(walk(factoryDir)).map(([p, t]) => `${p}\n${t}`).join("\n");
  const banned = [
    /[A-Za-z0-9._+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/, // an email
    /\/(?:Users|home)\/[A-Za-z0-9._-]+/, // a home path
    /\b(?!GH_HOST=github\.com\b)[A-Z][A-Z0-9_]{2,}=\S/, // an env assignment (GH_HOST=github.com is the public host an Inspector soul names, no private value)
    /\.local\b/, // a machine name
  ];
  for (const re of banned) assert.equal(re.test(text), false, String(re));
  // The owner's and the machines' names are read at run time (this user, this host, the linked machines, DROVER_PRIVATE_WORDS): this file spells none.
  for (const w of runtimePrivateWords()) assert.equal(wholeWord(text, w), false, "a private word is in factory/ (value not shown)");
  assert.deepEqual(scanSecrets(text), []);
});

test("CLI: drover-export.mjs --factory <dir> writes the saved herd as the same tree; it refuses a folder that is not empty or ours", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "factory-cli-"));
  const bin = path.join(root, "mods/drover-tasks/bin/drover-export.mjs");
  fs.writeFileSync(path.join(out, "shared.json"), JSON.stringify({ "drover.agents": defaults() }));
  const run = (dir) => spawnSync(process.execPath, [bin, "--home", out, "--souls", cliSoulsDir, "--factory", dir], { encoding: "utf8" });
  try {
    const target = path.join(out, "factory");
    let r = run(target);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^ok: wrote 13 agents, 5 squads/m);
    assert.deepEqual(walk(target), generate().files);
    fs.writeFileSync(path.join(target, "agents", "stale.md"), fs.readFileSync(path.join(target, "agents", "scout.md"), "utf8").replace('id: "scout"', 'id: "stale"'));
    r = run(target); // a valid earlier export: regenerated, the stale agent is gone
    assert.equal(r.status, 0, r.stdout);
    assert.deepEqual(walk(target), generate().files);
    const other = path.join(out, "other");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "keep.txt"), "mine");
    r = run(other);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^error:/m);
    assert.equal(fs.readFileSync(path.join(other, "keep.txt"), "utf8"), "mine");
    assert.deepEqual(fs.readdirSync(other), ["keep.txt"]);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("CLI: a folder is replaced only when it is exactly an earlier export; anything else (extra files, links, a fake factory.md) is refused untouched", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "factory-cli-"));
  const bin = path.join(root, "mods/drover-tasks/bin/drover-export.mjs");
  fs.writeFileSync(path.join(out, "shared.json"), JSON.stringify({ "drover.agents": defaults() }));
  const run = (dir) => spawnSync(process.execPath, [bin, "--home", out, "--souls", cliSoulsDir, "--factory", dir], { encoding: "utf8" });
  const refused = (dir, what) => { const r = run(dir); assert.equal(r.status, 1, `${what}: ${r.stdout}`); assert.match(r.stdout, /^error:/m, what); };
  try {
    const mk = (name) => { const d = path.join(out, name); assert.equal(run(d).status, 0); return d; };
    let d = mk("a");
    fs.writeFileSync(path.join(d, "agents", "precious.txt"), "mine");
    refused(d, "a foreign file under agents/");
    assert.equal(fs.readFileSync(path.join(d, "agents", "precious.txt"), "utf8"), "mine");
    assert.ok(fs.existsSync(path.join(d, "agents", "scout.md")), "nothing was deleted");
    d = mk("b");
    fs.writeFileSync(path.join(d, "notes.txt"), "mine");
    refused(d, "an extra top-level file");
    d = mk("c");
    fs.symlinkSync(os.tmpdir(), path.join(d, "squads", "evil.md"));
    refused(d, "a link inside squads/");
    d = path.join(out, "d");
    fs.mkdirSync(d);
    fs.mkdirSync(path.join(d, "factory.md"));
    refused(d, "factory.md that is a folder");
    const real = mk("e");
    const link = path.join(out, "link");
    fs.symlinkSync(real, link);
    refused(link, "a link as the target");
    assert.ok(fs.existsSync(path.join(real, "factory.md")));
    d = mk("g");
    fs.writeFileSync(path.join(d, "agents", "precious.md"), "my own notes, not an agent");
    refused(d, "unrelated prose in a .md under agents/");
    assert.equal(fs.readFileSync(path.join(d, "agents", "precious.md"), "utf8"), "my own notes, not an agent");
    d = mk("h");
    fs.writeFileSync(path.join(d, "factory.md"), "my own notes");
    refused(d, "a factory.md that is not a factory");
    assert.equal(fs.readFileSync(path.join(d, "factory.md"), "utf8"), "my own notes");
    d = mk("i");
    fs.writeFileSync(path.join(d, "squads", "half.md"), "---\nschema_version: 1\nid: \"half\"\n");
    refused(d, "a half-edited squad file");
    d = mk("j");
    fs.writeFileSync(path.join(d, "agents", "scout.md"), "---\nschema_version: 1\nid: \"scout\"\nbogus: 1\n---\n");
    refused(d, "an agent file the importer refuses");
    d = mk("f");
    fs.mkdirSync(path.join(d, "agents", "sub"));
    refused(d, "a folder inside agents/");
    assert.deepEqual(fs.readdirSync(out).filter((n) => n.startsWith(".")), [], "no staging or backup folder is left behind");
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("CLI: --defaults is gone, not a hidden substitute", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "factory-cli-"));
  const bin = path.join(root, "mods/drover-tasks/bin/drover-export.mjs");
  try {
    const r = spawnSync(process.execPath, [bin, "--home", out, "--defaults", "--factory", path.join(out, "factory")], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^error: bad arguments/m);
    assert.equal(fs.existsSync(path.join(out, "factory")), false);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test("a soul whose owning agent is not in the herd is named in the refusal (soul-owner-agent-missing), with no partial tree", () => {
  const cfg = { agents: [{ id: "ranch-hand", name: "Hand", command: "claude", soul: "scout", version: 1 }], squads: [] };
  const r = factoryTree(cfg, { souls: readSouls(), name: "x" });
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, [{ path: "agents/ranch-hand.md", rule: "soul-owner-agent-missing" }]);
});

test("factoryTree: coordinator true round-trips through Markdown frontmatter", () => {
  const cfg = defaults();
  delete cfg.agents.find((a) => a.id === "drover").coordinator;
  cfg.agents.find((a) => a.id === "wrangler").coordinator = true;
  const r = generate(cfg);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.files["agents/wrangler.md"], /^coordinator: true$/m);
  const parsed = parseFactory(r.files);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.agents.find((a) => a.id === "wrangler").coordinator, true);
  assert.equal(parsed.agents.filter((a) => a.coordinator === true).length, 1);
});

test("the starter factory marks drover as its Main coordinator", () => {
  assert.equal(source.agents.find((a) => a.id === "drover")?.coordinator, true);
});

test("factoryTree: a non-boolean coordinator marker is refused, never silently dropped", () => {
  const cfg = defaults();
  cfg.agents.find((a) => a.id === "drover").coordinator = "true";
  const r = generate(cfg);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.rule === "coordinator"), JSON.stringify(r.errors));
});
