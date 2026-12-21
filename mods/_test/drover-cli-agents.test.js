// The real `drover agents export|import` script against the real consumer (T-MWJHXZ6Q72Q). The CLI is a transport: no validation in the shell.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, unlinkSync, statSync, symlinkSync, chmodSync } from "node:fs";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

register("./hooks.js", import.meta.url);
const IO = await import("../_lib/io.js");
const HE = await import("../_lib/herd-export.js");
const CLI = join(dirname(fileURLToPath(import.meta.url)), "../drover-tasks/bin/drover");
const CFG = "drover.agents";
const SONNET = "claude --model claude-sonnet-5-5 --effort medium";
const agent = (id, o = {}) => ({ id, name: id.toUpperCase(), command: SONNET, instructions: "", version: 1, ...o });
const base = () => ({ agents: [agent("wrangler", { soul: "wrangler" }), agent("scout", { soul: "scout" })], squads: [{ id: "drive", name: "drive", leader: "wrangler", members: [{ agent: "scout", role: "Scout" }], version: 1 }] });
const fileText = JSON.stringify({ format: HE.FORMAT, version: 1, exported: "2026-11-16T00:00:00.000Z", app: "t", agents: [{ id: "fresh", name: "FRESH", command: SONNET, instructions: "hi" }], squads: [] });

let home, inbox, host, work, responder;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "icli-home-"));
  work = mkdtempSync(join(tmpdir(), "icli-work-"));
  inbox = join(home, "data/drover-inbox");
  mkdirSync(inbox, { recursive: true });
  const souls = join(home, "h/.config/drover-herdr/souls");
  mkdirSync(souls, { recursive: true });
  for (const n of ["scout", "wrangler", "_herd"]) writeFileSync(join(souls, `${n}.md`), n);
  host = globalThis.__host = { appHome: home, home: join(home, "h"), props: {}, notified: [], state: { [CFG]: base() }, agents: [], terminals: [], watchFolder: () => new Promise(() => {}), readTextFile: async (p) => { try { return readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } } };
  host.exec = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { encoding: "utf8" }, (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })));
  responder = null;
});
afterEach(() => { if (responder) clearInterval(responder); });

// A consumer: the real drain, started on a timer like the mod does (every pass reads the inbox).
const startConsumer = () => { const cx = { notify() {}, timer: { every() {} }, spawn: (fn) => Promise.resolve().then(() => fn(cx)).catch(() => {}) }; responder = setInterval(() => IO.watchInbox(cx), 20); };
const cli = (args, env = {}) => new Promise((resolve) => execFile("bash", [CLI, ...args], { encoding: "utf8", env: { ...process.env, HOME: join(home, "h"), HERDR_APP_HOME: home, DROVER_AGENTS_WAIT: "10", ...env } }, (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })));
const put = (text) => { const p = join(work, `f${Math.random().toString(36).slice(2)}.json`); writeFileSync(p, text); return p; };
const tokenOf = (s) => /^token: ([0-9a-f]{64})$/m.exec(s)?.[1];

test("import: dry run prints the plan and a token and writes nothing; --confirm applies; a second confirm of the same plan is stale", async () => {
  startConsumer();
  const f = put(fileText);
  const d = await cli(["agents", "import", f]);
  assert.equal(d.code, 0, d.stderr + d.stdout);
  assert.match(d.stdout, /add agent fresh/);
  assert.equal(host.state[CFG].agents.length, 2);
  const c = await cli(["agents", "import", f, "--confirm", tokenOf(d.stdout)]);
  assert.equal(c.code, 0, c.stderr + c.stdout);
  assert.match(c.stdout, /^ok: applied 1/);
  assert.deepEqual(host.state[CFG].agents.map((a) => a.id), ["wrangler", "scout", "fresh"]);
  const again = await cli(["agents", "import", f, "--confirm", tokenOf(d.stdout)]);
  assert.notEqual(again.code, 0);
  assert.match(again.stdout, /^stale:/);
  assert.equal(host.state[CFG].agents.length, 3);
});

test("import: a changed file is stale, a bad file is an error from the consumer (the shell validates nothing)", async () => {
  startConsumer();
  const d = await cli(["agents", "import", put(fileText)]);
  const other = put(fileText.replace("hi", "changed"));
  const c = await cli(["agents", "import", other, "--confirm", tokenOf(d.stdout)]);
  assert.notEqual(c.code, 0);
  assert.match(c.stdout, /^stale:/);
  const bad = await cli(["agents", "import", put("{nope")]);
  assert.notEqual(bad.code, 0);
  assert.match(bad.stdout, /^error:/);
  assert.equal(host.state[CFG].agents.length, 2);
});

test("import: usage errors never reach the inbox", async () => {
  for (const args of [["agents"], ["agents", "import"], ["agents", "import", "/nope/missing.json"], ["agents", "import", put(fileText), "--confirm", "short"], ["agents", "import", put(fileText), "--copy"], ["agents", "bogus"]]) {
    const r = await cli(args);
    assert.notEqual(r.code, 0, args.join(" "));
  }
  assert.deepEqual(readdirSync(inbox), []);
});

test("an old consumer (protocol 3) is refused cleanly: the request is never sent", async () => {
  responder = setInterval(() => {
    for (const n of readdirSync(inbox).filter((x) => x.endsWith(".json"))) {
      const cmd = JSON.parse(readFileSync(join(inbox, n), "utf8"));
      unlinkSync(join(inbox, n));
      writeFileSync(join(inbox, n.replace(/\.json$/, ".result")), cmd.op === "protocol" ? "ok: protocol 3" : "error: Unknown drover command");
    }
  }, 5);
  for (const args of [["agents", "import", put(fileText)], ["agents", "export"]]) {
    const r = await cli(args, NO_NODE);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /too old.*protocol 4/s);
    assert.equal(r.stdout, "");
  }
  assert.deepEqual(readdirSync(inbox).filter((n) => n.endsWith(".json")), [], "only the probes were sent");
});

test("no mod open: import says queued and leaves the request in the inbox", async () => {
  const r = await cli(["agents", "import", put(fileText)], { DROVER_AGENTS_WAIT: "1" });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /^queued: no Drover/m);
  const ops = readdirSync(inbox).filter((n) => n.endsWith(".json")).map((n) => JSON.parse(readFileSync(join(inbox, n), "utf8")).op).sort();
  assert.deepEqual(ops, ["agents-import", "protocol"]);
});

// ---- review 1
const NO_NODE = { DROVER_NODE: "/nonexistent/node", DROVER_AGENTS_WAIT: "1" };
const withShared = () => writeFileSync(join(home, "shared.json"), JSON.stringify({ "drover.agents": base() }));

test("headless export: no mod open, node reads shared.json through the core; same bytes of meaning as the consumer's export", async () => {
  withShared();
  const r = await cli(["agents", "export", "--agent", "scout"], { DROVER_AGENTS_WAIT: "1" });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /^ok: exported 1 agent/);
  const viaNode = JSON.parse(r.stdout);
  assert.deepEqual(viaNode.agents.map((a) => a.id), ["scout"]);
  assert.match(viaNode.agents[0].soulHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(readdirSync(inbox), [], "nothing was sent to the inbox");
  startConsumer();
  const viaMod = JSON.parse((await cli(["agents", "export", "--agent", "scout"], NO_NODE)).stdout);
  assert.equal(viaNode.agents[0].soulHash, viaMod.agents[0].soulHash, "both paths hash the soul the same way");
  assert.deepEqual(viaNode.agents, viaMod.agents);
});

test("headless export: filters, a secret and a bad id are errors from the core", async () => {
  const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
  writeFileSync(join(home, "shared.json"), JSON.stringify({ "drover.agents": { ...base(), agents: [...base().agents, agent("leaky", { instructions: `k ${GHP}` })] } }));
  const leak = await cli(["agents", "export"], { DROVER_AGENTS_WAIT: "1" });
  assert.notEqual(leak.code, 0);
  assert.match(leak.stderr, /leaky/);
  assert.ok(!leak.stderr.includes(GHP) && !leak.stdout.includes(GHP));
  withShared();
  assert.notEqual((await cli(["agents", "export", "--squad", "nope"], { DROVER_AGENTS_WAIT: "1" })).code, 0);
});

test("no node and no mod: export refuses cleanly", async () => {
  const e = await cli(["agents", "export"], NO_NODE);
  assert.notEqual(e.code, 0);
  assert.match(e.stderr, /no Drover Tasks, Needs you, Board or Wakeups mod is open/);
});

test("--out: a file created while the export waits is never overwritten; a symlink is refused; a good file is 0600", async () => {
  const out = join(work, "race.json");
  responder = setInterval(() => {
    for (const nm of readdirSync(inbox).filter((x) => x.endsWith(".json"))) {
      const cmd = JSON.parse(readFileSync(join(inbox, nm), "utf8"));
      unlinkSync(join(inbox, nm));
      if (cmd.op === "agents-export") { writeFileSync(out, "precious"); chmodSync(out, 0o644); }
      writeFileSync(join(inbox, nm.replace(/\.json$/, ".result")), cmd.op === "protocol" ? "ok: protocol 4" : `ok: exported 0 agents, 0 squads\n---\n{"a":1}`);
    }
  }, 5);
  const r = await cli(["agents", "export", "--out", out], NO_NODE);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /exists/);
  assert.equal(readFileSync(out, "utf8"), "precious");
  assert.equal(statSync(out).mode & 0o777, 0o644, "untouched");
  clearInterval(responder); responder = null;
  const target = join(work, "target.json");
  const link = join(work, "link.json");
  symlinkSync(target, link);
  startConsumer();
  const l = await cli(["agents", "export", "--out", link], NO_NODE);
  assert.notEqual(l.code, 0);
  assert.ok(!existsSync(target), "the symlink was not followed");
  const ok = join(work, "good.json");
  assert.equal((await cli(["agents", "export", "--out", ok], NO_NODE)).code, 0);
  assert.equal(statSync(ok).mode & 0o777, 0o600);
});

test("export: JSON on stdout, the header on stderr; filters travel to the consumer", async () => {
  startConsumer();
  const r = await cli(["agents", "export", "--agent", "scout"], NO_NODE);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /^ok: exported 1 agent, 0 squads/);
  assert.deepEqual(JSON.parse(r.stdout).agents.map((a) => a.id), ["scout"]);
  const s = await cli(["agents", "export", "--squad", "drive"], NO_NODE);
  assert.deepEqual(JSON.parse(s.stdout).agents.map((a) => a.id).sort(), ["scout", "wrangler"]);
  const bad = await cli(["agents", "export", "--agent", "nope"], NO_NODE);
  assert.notEqual(bad.code, 0);
  assert.match(bad.stderr, /^error: .*nope/);
});

test("export --out writes a private new file and refuses to overwrite", async () => {
  startConsumer();
  const out = join(work, "herd.json");
  const r = await cli(["agents", "export", "--out", out], NO_NODE);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(out, "utf8")).format, HE.FORMAT);
  assert.equal(statSync(out).mode & 0o077, 0, "owner only");
  assert.equal(r.stdout, "");
  const again = await cli(["agents", "export", "--out", out], NO_NODE);
  assert.notEqual(again.code, 0);
  assert.match(again.stderr, /exists/);
  assert.ok(existsSync(out));
});

test("a node that cannot load the core (exit 3) falls back to an open mod; any other node failure is final", async () => {
  const fake = (code) => { const f = join(work, `node-${code}`); writeFileSync(f, `#!/bin/sh\necho "error: fake"\nexit ${code}\n`); chmodSync(f, 0o755); return f; };
  startConsumer();
  const viaMod = await cli(["agents", "export", "--agent", "scout"], { DROVER_NODE: fake(3) });
  assert.equal(viaMod.code, 0, viaMod.stderr);
  assert.deepEqual(JSON.parse(viaMod.stdout).agents.map((a) => a.id), ["scout"]);
  const final = await cli(["agents", "export"], { DROVER_NODE: fake(1) });
  assert.notEqual(final.code, 0);
  assert.match(final.stderr, /^error: fake/);
});

test("headless export through a symlink installed elsewhere (the box1 ~/.local/bin/drover layout)", async () => {
  withShared();
  const bin = mkdtempSync(join(tmpdir(), "icli-bin-"));
  const link = join(bin, "drover");
  symlinkSync(CLI, link);
  const chain = join(bin, "drover2"); // a link to a link, relative target
  symlinkSync("drover", chain);
  for (const l of [link, chain]) {
    const r = await new Promise((resolve) => execFile("bash", [l, "agents", "export", "--agent", "scout"], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home, DROVER_AGENTS_WAIT: "1" } }, (e, stdout, stderr) => resolve({ code: e ? 1 : 0, stdout, stderr })));
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).agents.map((a) => a.id), ["scout"]);
  }
  assert.deepEqual(readdirSync(inbox), [], "node answered, no mod needed");
});

test("headless export: the user's real home (HOME, not --home) becomes ~, and the local-path warnings are printed", async () => {
  const H = mkdtempSync(join(tmpdir(), "icli-realhome-"));
  const cfg = base();
  cfg.agents[0].command = `${SONNET} --add-dir ${H}/notes`;
  cfg.agents[0].instructions = `read ${H}/docs/a.md`;
  writeFileSync(join(home, "shared.json"), JSON.stringify({ "drover.agents": cfg }));
  const r = await cli(["agents", "export", "--agent", "wrangler"], { DROVER_AGENTS_WAIT: "1", HOME: H });
  assert.equal(r.code, 0, r.stderr);
  const a = JSON.parse(r.stdout).agents[0];
  assert.equal(a.command, `${SONNET} --add-dir ~/notes`);
  assert.equal(a.instructions, "read ~/docs/a.md");
  assert.ok(!r.stdout.includes(H) && !r.stderr.includes(H));
  assert.match(r.stderr, /warning: wrangler · command · local-path/);
  assert.match(r.stderr, /warning: wrangler · instructions · local-path/);
});

test("export through the consumer (no node): same ~ rewrite and warnings", async () => {
  const cfg = base();
  cfg.agents[0].command = `${SONNET} --add-dir ${host.home}/notes`;
  host.state[CFG] = cfg;
  startConsumer();
  const r = await cli(["agents", "export", "--agent", "wrangler"], NO_NODE);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).agents[0].command, `${SONNET} --add-dir ~/notes`);
  assert.match(r.stderr, /warning: wrangler · command · local-path/);
});

// #70 raised PROTOCOL to 5. Every gate is a minimum: an install on 4 (box1) keeps working, and so does 5.
test("agents export passes the protocol gate at 4 and at 5 (a minimum, not an equality)", async () => {
  for (const level of [4, 5]) {
    responder = setInterval(() => {
      for (const nm of readdirSync(inbox).filter((x) => x.endsWith(".json"))) {
        const cmd = JSON.parse(readFileSync(join(inbox, nm), "utf8"));
        unlinkSync(join(inbox, nm));
        writeFileSync(join(inbox, nm.replace(/\.json$/, ".result")), cmd.op === "protocol" ? `ok: protocol ${level}` : `ok: exported 0 agents, 0 squads\n---\n{"a":1}`);
      }
    }, 5);
    const r = await cli(["agents", "export"], NO_NODE);
    assert.equal(r.code, 0, `protocol ${level}: ${r.stderr}`);
    assert.equal(r.stdout.trim(), '{"a":1}');
    clearInterval(responder); responder = null;
  }
});

// ---- F8 (T-MXTQH021C7Q): a machine with no saved agents has no hidden default herd
for (const [label, shared] of [
  ["no shared.json", null],
  ["no drover.agents key", { "drover.tasks": [] }],
  ["null config", { "drover.agents": null }],
  ["agents not an array", { "drover.agents": { agents: "x", squads: [] } }],
  ["squads not an array", { "drover.agents": { agents: [], squads: {} } }],
]) {
  test(`headless export, ${label}: an error, no default herd, nothing sent to the inbox`, async () => {
    if (shared) writeFileSync(join(home, "shared.json"), JSON.stringify(shared));
    const r = await cli(["agents", "export"], { DROVER_AGENTS_WAIT: "1" });
    assert.notEqual(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stderr, /^error:/);
    assert.ok(!r.stderr.includes("trail-boss") && !r.stdout.includes("trail-boss"));
    assert.deepEqual(readdirSync(inbox), []);
  });
}

test("squads, no saved or corrupt herd: no default squad names are printed and the read does not crash", async () => {
  for (const saved of [{ "drover.tasks": [] }, { "drover.agents": "corrupt" }, { "drover.agents": { agents: "corrupt", squads: "corrupt" } }, { "drover.agents": { agents: [{}], squads: [{}] } }]) {
    writeFileSync(join(home, "shared.json"), JSON.stringify(saved));
    const r = await cli(["squads"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no squads or agents yet/);
    assert.doesNotMatch(r.stdout, /cattle-drive|stray|scouting|dev-review|trail-boss/);
  }
});

test("headless export: an intentionally empty saved herd stays empty; a corrupt shared.json is an error, not the defaults", async () => {
  writeFileSync(join(home, "shared.json"), JSON.stringify({ "drover.agents": { agents: [], squads: [] } }));
  const empty = await cli(["agents", "export"], { DROVER_AGENTS_WAIT: "1" });
  assert.notEqual(empty.code, 0, "the core refuses an empty herd; the defaults do not replace it");
  assert.match(empty.stderr, /^error:/);
  assert.ok(!empty.stderr.includes("trail-boss") && !empty.stdout.includes("trail-boss"));
  writeFileSync(join(home, "shared.json"), "{not json");
  const bad = await cli(["agents", "export"], { DROVER_AGENTS_WAIT: "1" });
  assert.notEqual(bad.code, 0);
  assert.match(bad.stderr, /^error: cannot read shared\.json/);
  assert.equal(bad.stdout.trim(), "");
});

test("no node: the export through the mod says the headless route was skipped (stderr only; stdout stays the file)", async () => {
  startConsumer();
  const r = await cli(["agents", "export", "--agent", "scout"], NO_NODE);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /^ok: exported 1 agent[^\n]*\n(.*\n)*note: node not found \(\/nonexistent\/node\)/);
  assert.deepEqual(JSON.parse(r.stdout).agents.map((a) => a.id), ["scout"]);
  const fake = join(work, "node-3"); writeFileSync(fake, "#!/bin/sh\nexit 3\n"); chmodSync(fake, 0o755);
  const r3 = await cli(["agents", "export", "--agent", "scout"], { DROVER_NODE: fake });
  assert.match(r3.stderr, /note: this node cannot load the export core/);
  const ok = await cli(["agents", "export", "--agent", "scout"], { DROVER_AGENTS_WAIT: "1" });
  assert.doesNotMatch(ok.stderr, /note:/);
});

// ---- F2 (T-MXTQGXPHJT9): the CLI JSON path and the factory importer are one planner

test("import: the CLI plan rows equal the factory plan rows for the same data; no soul row, no origin, no soul file written", async () => {
  startConsumer();
  const souls = { scout: HE.soulHash("scout", "_herd"), wrangler: HE.soulHash("wrangler", "_herd") };
  const agents = [{ id: "fresh", name: "FRESH", command: SONNET, instructions: "" }, { id: "wrangler", name: "WRANGLER", soul: "wrangler", soulHash: souls.wrangler, command: "claude --model other", instructions: "" }];
  const squads = [{ id: "crew", name: "crew", leader: "fresh", members: [{ agent: "wrangler", role: "W" }] }];
  const text = JSON.stringify({ format: HE.FORMAT, version: 1, exported: "2026-11-16T00:00:00.000Z", app: "t", agents, squads });
  const d = await cli(["agents", "import", put(text)]);
  assert.equal(d.code, 0, d.stderr + d.stdout);
  const factory = { origin: { url: "https://github.com/acme/factory", commit: "a".repeat(40) }, agents: agents.map((a) => ({ ...a, role: "r", version: 1 })), squads: squads.map((s) => ({ ...s, version: 1 })), souls: { wrangler: "wrangler", _herd: "_herd" } };
  const ctx = { localSouls: souls, localSoulTexts: { scout: "scout", wrangler: "wrangler", _herd: "_herd" }, envIds: new Set(), supported: 1 };
  const fp = HE.factoryPlan(base(), factory, ctx, {});
  assert.equal(fp.ok, true, JSON.stringify(fp.errors));
  const want = fp.rows.filter((r) => r.kind !== "soul").map((r) => `${r.action} ${r.kind} ${r.id}`);
  const got = d.stdout.split("\n").filter((l) => /^(add|skip|keep|copy|overwrite|blocked) (agent|squad) /.test(l));
  assert.deepEqual(got, want);
  assert.ok(!/soul /.test(got.join("\n")));
  const c = await cli(["agents", "import", put(text), "--confirm", tokenOf(d.stdout)]);
  assert.equal(c.code, 0, c.stderr + c.stdout);
  assert.ok(host.state[CFG].agents.every((a) => a.origin === undefined));
  assert.deepEqual(readdirSync(join(home, "h/.config/drover-herdr/souls")).sort(), ["_herd.md", "scout.md", "wrangler.md"]);
});

test("import: a command in the file is data; dry run and confirm never run it (sentinel)", async () => {
  startConsumer();
  const sentinel = join(work, "sentinel-ran");
  const t = JSON.stringify({ format: HE.FORMAT, version: 1, exported: "2026-11-16T00:00:00.000Z", app: "t", agents: [{ id: "boom", name: "BOOM", command: `touch ${sentinel}`, instructions: "" }], squads: [] });
  const f = put(t);
  const d = await cli(["agents", "import", f]);
  assert.match(d.stdout, /add agent boom/);
  assert.equal(existsSync(sentinel), false);
  const c = await cli(["agents", "import", f, "--confirm", tokenOf(d.stdout)]);
  assert.equal(c.code, 0, c.stderr + c.stdout);
  assert.equal(host.state[CFG].agents.find((a) => a.id === "boom").command, `touch ${sentinel}`);
  assert.equal(existsSync(sentinel), false);
});

// ---- F4 (T-MXTQGYNSN5X): drover agents export --factory <dir>
test("export --factory writes the saved herd as a factory folder the importer parses; the soul texts come from the home souls", async () => {
  withShared();
  const dir = join(work, "fx");
  const r = await cli(["agents", "export", "--factory", dir], { DROVER_AGENTS_WAIT: "1" });
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /^ok: wrote 2 agents, 1 squads/);
  assert.deepEqual(readdirSync(dir).sort(), ["agents", "factory.md", "squads"]);
  assert.match(readFileSync(join(dir, "agents/scout.md"), "utf8"), /^---\nschema_version: 1\nid: "scout"[\s\S]*\n---\nscout$/);
  assert.equal(readFileSync(join(dir, "agents/_herd.md"), "utf8"), "_herd");
  assert.deepEqual(readdirSync(inbox), [], "a local file write: nothing was sent to the inbox");
});

test("export --factory: a legacy mod soul is only a fallback; a data-dir soul with the same name wins", async () => {
  withShared();
  const data = join(home, "h/.config/drover-herdr/souls");
  rmSync(data, { recursive: true, force: true }); mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "scout.md"), "data scout");
  const legacy = join(home, "mods/drover-agents/souls"); mkdirSync(legacy, { recursive: true });
  for (const [n, text] of [["scout", "legacy scout"], ["wrangler", "legacy wrangler"], ["_herd", "legacy herd"]]) writeFileSync(join(legacy, `${n}.md`), text);
  const dir = join(work, "legacy-fx");
  const r = await cli(["agents", "export", "--factory", dir], { DROVER_AGENTS_WAIT: "1" });
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.match(readFileSync(join(dir, "agents/scout.md"), "utf8"), /\n---\ndata scout$/);
  assert.match(readFileSync(join(dir, "agents/wrangler.md"), "utf8"), /\n---\nlegacy wrangler$/);
  assert.equal(readFileSync(join(dir, "agents/_herd.md"), "utf8"), "legacy herd");
});

test("export --factory: a valid data-dir soul never reads a malformed legacy file of the same name", async () => {
  withShared();
  const legacy = join(home, "mods/drover-agents/souls"); mkdirSync(legacy, { recursive: true });
  mkdirSync(join(legacy, "wrangler.md")); mkdirSync(join(legacy, "_herd.md")); // not files: reading either would fail
  const dir = join(work, "per-file-fx");
  const r = await cli(["agents", "export", "--factory", dir], { DROVER_AGENTS_WAIT: "1" });
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.match(readFileSync(join(dir, "agents/wrangler.md"), "utf8"), /\n---\nwrangler$/);
  assert.equal(readFileSync(join(dir, "agents/_herd.md"), "utf8"), "_herd");
});

test("export --factory: another folder is refused untouched; --out and filters are refused; a secret blocks it", async () => {
  withShared();
  const dir = join(work, "foreign");
  mkdirSync(dir);
  writeFileSync(join(dir, "keep.txt"), "mine");
  let r = await cli(["agents", "export", "--factory", dir], { DROVER_AGENTS_WAIT: "1" });
  assert.notEqual(r.code, 0);
  assert.deepEqual(readdirSync(dir), ["keep.txt"]);
  r = await cli(["agents", "export", "--factory", join(work, "x"), "--agent", "scout"], { DROVER_AGENTS_WAIT: "1" });
  assert.notEqual(r.code, 0);
  assert.equal(existsSync(join(work, "x")), false);
  const leaky = base();
  leaky.agents[0].command += ` --token ${"gh" + "p_"}A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8`;
  writeFileSync(join(home, "shared.json"), JSON.stringify({ "drover.agents": leaky }));
  r = await cli(["agents", "export", "--factory", join(work, "y")], { DROVER_AGENTS_WAIT: "1" });
  assert.notEqual(r.code, 0);
  assert.equal(existsSync(join(work, "y")), false);
  assert.ok(!r.stdout.includes("A1b2C3d4"), "the value is never printed");
  r = await cli(["agents", "export", "--factory", join(work, "z")], NO_NODE);
  assert.notEqual(r.code, 0, "node only: no mod fallback");
});
