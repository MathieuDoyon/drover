import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { createFactoryFetch, gitEnv, classifyFailure, blockedAddress, helperChain, LIMITS } from "./factory-fetch.js";
import * as http from "node:http";
import * as zlib from "node:zlib";
import { spawn } from "node:child_process";
import { parseUrl } from "./factory.js";
import { sha256 } from "./herd-export.js";
import { until } from "../_test/stubs/until.js";

// No network anywhere in this file. Real git runs against local bare repos reached through the test-only file seam;
// script-only cases use a fake exec. Secret-shaped values are built from parts (leak scan).
const SECRET = "gh" + "p_" + "ZZ9yX8wV7uT6sR5qP4oN3mL2kJ1iH0gF9eDc";
const SENTINEL_NAME = "SENTINEL-RAN";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ffetch-"));
const git = (cwd, args, env = {}) => execFileSync("git", args, { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", ...env } });

// The real exec: argv array, no shell, a hard timeout and a stdout cap, like the host's exec.
const realExec = (calls) => (cmd, args, opts = {}) => new Promise((resolve) => {
  calls?.push({ cmd, args, opts });
  execFile(cmd, args, { cwd: opts.cwd, timeout: opts.timeout ?? 30000, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") }));
});

const FACTORY_MD = "---\nschema_version: 1\nname: Test factory\n---\n";
const agentMd = (id, cmd = "echo hi") => `---\nschema_version: 1\nid: ${id}\nname: ${id}\nrole: r\ncommand: ${cmd}\nversion: 1\n---\nBody for ${id}\n`;
const squadMd = (id, leader, members) => `---\nschema_version: 1\nid: ${id}\nname: ${id}\nleader: ${leader}\nversion: 1\nmembers:\n${members.map((m) => `  - agent: ${m}\n    role: "r"`).join("\n")}\n---\n`;
const GOOD = { "factory.md": FACTORY_MD, "agents/a1.md": agentMd("a1"), "agents/a2.md": agentMd("a2"), "squads/s1.md": squadMd("s1", "a1", ["a1", "a2"]) };

// A bare repo with the files under `folder` on branch main. `extra(work)` may add hostile entries before the commit.
function fixture(files, { folder = "factory", extra } = {}) {
  const root = tmp();
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  git(work, ["init", "-q", "-b", "main"]);
  for (const [p, t] of Object.entries(files)) { const f = path.join(work, folder, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
  fs.writeFileSync(path.join(work, "README.md"), "outside the folder\n");
  extra?.(work);
  git(work, ["add", "-A"]);
  git(work, ["commit", "-q", "-m", "c1"]);
  const bare = path.join(root, "bare.git");
  git(root, ["clone", "-q", "--bare", work, bare]);
  git(bare, ["config", "uploadpack.allowFilter", "true"]);
  git(bare, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
  const commit = git(bare, ["rev-parse", "main"]).trim();
  return { root, work, bare, commit, push(files2, msg = "c2") { for (const [p, t] of Object.entries(files2)) { const f = path.join(work, folder, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); } git(work, ["add", "-A"]); git(work, ["commit", "-q", "-m", msg]); git(work, ["push", "-q", bare, "main"]); return git(bare, ["rev-parse", "main"]).trim(); } };
}

const parsed = (folder = "factory", branch = "main") => ({ ...parseUrl(`https://github.com/acme/factory/tree/${branch}/${folder}`) });
const plain = (o = {}) => ({ host: "github.com", repo: "acme/factory", branch: "main", folder: "factory", ambiguous: false, ...o });

function setup(fx, extra = {}) {
  const cacheRoot = tmp();
  const calls = [];
  let t = 1000000;
  const deps = { exec: realExec(calls), fs: fsp, cacheRoot, now: () => (t += 1000), home: tmp(), helpers: [], resolve: async () => ["140.82.112.3"], testSeam: { fileUrl: () => `file://${fx.bare}` }, ...extra };
  return { f: createFactoryFetch(deps), cacheRoot, calls, deps, tick: (ms) => { t += ms; } };
}

const listAll = (dir) => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(p); } }; if (fs.existsSync(dir)) walk(dir); return out; };
const noStaging = (cacheRoot) => assert.deepEqual(listAll(cacheRoot).filter((p) => /\.(stage|tmp)/.test(p)), [], "a partial staging was left behind");

// ---- the happy path and the cache (5.1)

test("fetch: a good factory is fetched into the cache path with meta and a count", async () => {
  const fx = fixture(GOOD); const { f, cacheRoot } = setup(fx);
  const r = await f.refresh(parsed(), { force: true });
  assert.equal(r.state, "fresh");
  assert.equal(r.commit, fx.commit);
  assert.deepEqual(r.count, { agents: 2, squads: 1 });
  assert.deepEqual(Object.keys(r.files).sort(), Object.keys(GOOD).sort());
  assert.match(r.dir, new RegExp(`^${cacheRoot}/github\\.com/acme/factory/main/[0-9a-f]{8}$`));
  const meta = JSON.parse(fs.readFileSync(path.join(r.dir, "meta.json"), "utf8"));
  assert.equal(meta.commit, fx.commit);
  assert.equal(meta.error, null);
  assert.equal(typeof meta.fetchedAt, "number");
  assert.equal(fs.readFileSync(path.join(r.dir, "files/agents/a1.md"), "utf8"), GOOD["agents/a1.md"]);
  noStaging(cacheRoot);
});

test("fetch: only schema files are kept; README and other files are not read", async () => {
  const fx = fixture({ ...GOOD, "notes.txt": "x", "agents/readme.txt": "y" }); const { f } = setup(fx);
  const r = await f.refresh(parsed(), { force: true });
  assert.deepEqual(Object.keys(r.files).sort(), Object.keys(GOOD).sort());
});

test("check: an unchanged commit does no fetch and keeps the copy", async () => {
  const fx = fixture(GOOD); const { f, calls } = setup(fx);
  await f.refresh(parsed(), { force: true });
  const before = calls.filter((c) => c.args.includes("fetch")).length;
  const r = await f.refresh(parsed(), { force: true });
  assert.equal(r.state, "fresh");
  assert.equal(calls.filter((c) => c.args.includes("fetch")).length, before, "fetched again for the same commit");
});

test("check: a new commit is fetched and replaces the copy", async () => {
  const fx = fixture(GOOD); const { f } = setup(fx);
  await f.refresh(parsed(), { force: true });
  const c2 = fx.push({ "agents/a3.md": agentMd("a3") });
  const r = await f.refresh(parsed(), { force: true });
  assert.equal(r.commit, c2);
  assert.equal(r.count.agents, 3);
});

test("a restart keeps the source link: read() returns the cache with no network", async () => {
  const fx = fixture(GOOD); const a = setup(fx);
  await a.f.refresh(parsed(), { force: true });
  const calls = [];
  const b = createFactoryFetch({ ...a.deps, exec: realExec(calls) });
  const r = await b.read(parsed());
  assert.equal(r.state, "fresh");
  assert.equal(r.commit, fx.commit);
  assert.equal(calls.length, 0);
});

test("read: nothing cached is unavailable, never an empty success", async () => {
  const fx = fixture(GOOD); const { f } = setup(fx);
  const r = await f.read(parsed());
  assert.equal(r.state, "unavailable");
  assert.equal(r.files, undefined);
});

// ---- R10 refresh, stale, coalesce, ordering

const failing = (stderr, code = 128) => async () => ({ code, stdout: "", stderr });

test("R10: offline after a good fetch keeps the last copy marked stale with time and error code", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  const good = await s.f.refresh(parsed(), { force: true });
  const bad = createFactoryFetch({ ...s.deps, exec: failing("fatal: unable to access 'https://github.com/acme/factory/': Could not resolve host: github.com") });
  const r = await bad.refresh(parsed(), { force: true });
  assert.equal(r.state, "stale");
  assert.equal(r.error, "dns");
  assert.equal(r.commit, good.commit);
  assert.deepEqual(Object.keys(r.files).sort(), Object.keys(GOOD).sort());
  assert.equal(typeof r.lastTry, "number");
  assert.equal(r.fetchedAt, good.fetchedAt);
  const again = await createFactoryFetch(s.deps).read(parsed());
  assert.equal(again.state, "stale", "the stale mark survives a restart");
});

for (const [name, stderr, code, want] of [
  ["timeout", "", "TIMEOUT", "timeout"],
  ["401", "fatal: unable to access 'https://github.com/a/b/': The requested URL returned error: 401", 128, "auth"],
  ["403", "remote: Permission denied\nfatal: unable to access 'https://github.com/a/b/': The requested URL returned error: 403", 128, "auth"],
  ["404", "remote: Repository not found.\nfatal: repository 'https://github.com/a/b/' not found", 128, "notfound"],
  ["429", "fatal: unable to access 'https://github.com/a/b/': The requested URL returned error: 429", 128, "ratelimit"],
]) {
  test(`R10: ${name} after a good fetch keeps the copy stale (${want})`, async () => {
    const fx = fixture(GOOD); const s = setup(fx);
    await s.f.refresh(parsed(), { force: true });
    const exec = async () => (code === "TIMEOUT" ? { code: 1, stdout: "", stderr: "", timedOut: true } : { code, stdout: "", stderr });
    const r = await createFactoryFetch({ ...s.deps, exec }).refresh(parsed(), { force: true });
    assert.equal(r.state, "stale");
    assert.equal(r.error, want);
    assert.equal(r.count.agents, 2);
  });
}

test("R10: a failure with no cache is unavailable with the code, never an empty success", async () => {
  const fx = fixture(GOOD); const s = setup(fx, { exec: failing("fatal: unable to access: Could not resolve host: github.com") });
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "dns");
  assert.equal(r.files, undefined);
});

test("R10: a failed refresh cannot replace or damage the good copy on disk", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  const good = await s.f.refresh(parsed(), { force: true });
  const snap = listAll(good.dir).map((p) => [p, fs.readFileSync(p, "utf8")]).filter(([p]) => !p.endsWith("meta.json"));
  fx.push({ "agents/a2.md": "garbage with no front matter" }); // a new commit whose content fails to parse
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "stale");
  assert.equal(r.error, "invalid");
  for (const [p, t] of snap) assert.equal(fs.readFileSync(p, "utf8"), t);
});

test("R10: refresh is limited to once per 5 minutes unless forced", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(parsed());
  const n = s.calls.length;
  await s.f.refresh(parsed());
  assert.equal(s.calls.length, n, "refreshed again inside 5 minutes");
  s.tick(5 * 60 * 1000 + 1);
  await s.f.refresh(parsed());
  assert.ok(s.calls.length > n, "no refresh after 5 minutes");
  const m = s.calls.length;
  await s.f.refresh(parsed(), { force: true });
  assert.ok(s.calls.length > m, "force (the Refresh button) must go through");
});

test("R10: concurrent refreshes coalesce into one run", async () => {
  const fx = fixture(GOOD);
  const one = setup(fx);
  await one.f.refresh(parsed(), { force: true });
  const per = one.calls.length;
  const s = setup(fx);
  const [a, b, c] = await Promise.all([s.f.refresh(parsed(), { force: true }), s.f.refresh(parsed(), { force: true }), s.f.refresh(parsed())]);
  assert.equal(s.calls.length, per, "three concurrent refreshes did the work of one");
  assert.equal(a.commit, b.commit);
  assert.equal(b.commit, c.commit);
});

test("R10: a late older result never replaces a newer one", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(parsed(), { force: true });
  const c2 = fx.push({ "agents/a3.md": agentMd("a3") });
  // Run A: its exec hangs until released (a refresh the caller gave up on).
  let release; const gate = new Promise((r) => { release = r; });
  const slow = createFactoryFetch({ ...s.deps, exec: async (...a) => { await gate; return realExec()(...a); }, timer: () => ({ promise: new Promise(() => {}), cancel() {} }) });
  const timeoutNow = { fired: null };
  const aP = slow.refresh(parsed(), { force: true, abandon: new Promise((r) => { timeoutNow.fired = r; }) });
  timeoutNow.fired();
  const aRes = await aP;
  assert.equal(aRes.state, "stale"); // gave up
  // Run B on the same store succeeds with the new commit.
  const b = await createFactoryFetch(s.deps).refresh(parsed(), { force: true });
  assert.equal(b.commit, c2);
  release();
  await slow.settled();
  const after = await createFactoryFetch(s.deps).read(parsed());
  assert.equal(after.commit, c2, "the abandoned run overwrote the newer copy");
  assert.equal(after.error, null, "the abandoned run's failure cleared the newer state");
});

// ---- R4 fetch isolation

test("R4: git runs with an isolated env, no prompt, redirects off, protocols pinned, no shell, `--` before the ref", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(parsed(), { force: true });
  assert.ok(s.calls.length > 0);
  for (const c of s.calls) {
    const argv = [c.cmd, ...c.args];
    assert.equal(c.cmd, "env", "git is wrapped in env -i, argv only");
    assert.equal(c.args[0], "-i");
    const kv = c.args.filter((a) => /^[A-Z_]+=/.test(a));
    const env = Object.fromEntries(kv.map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
    assert.equal(env.GIT_TERMINAL_PROMPT, "0");
    assert.equal(env.GIT_CONFIG_GLOBAL, "/dev/null");
    assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
    assert.equal(env.GIT_ASKPASS, undefined);
    assert.equal(env.SSH_ASKPASS, undefined);
    assert.ok(argv.includes("git"));
    const j = argv.join(" ");
    if (c.args.includes("fetch") || c.args.includes("ls-remote")) {
      assert.match(j, /http\.followRedirects=false/);
      assert.match(j, /protocol\.allow=never/);
      assert.match(j, /protocol\.https\.allow=always/);
      assert.match(j, /core\.hooksPath=\/dev\/null/);
      assert.match(j, /core\.fsmonitor=false/);
      assert.match(j, /submodule\.recurse=false/);
      assert.ok(argv.includes("--"), "no -- before the remote and refs");
    }
    assert.ok(!/protocol\.(ssh|ext|git|http)\.allow/.test(j), "a transport other than https is on");
  }
});

test("R4: the file transport is on only through the test seam (production never passes it)", async () => {
  const fx = fixture(GOOD);
  const calls = [];
  const exec = async (cmd, args) => { calls.push({ cmd, args }); return { code: 128, stdout: "", stderr: "Could not resolve host: github.com" }; };
  const s = setup(fx, { exec, testSeam: undefined });
  const r = await s.f.refresh(parsed(), { force: true });
  assert.notEqual(r.state, "fresh");
  assert.ok(calls.length > 0);
  assert.ok(calls.every((c) => !c.args.some((a) => /^file:|protocol\.file/.test(a))), "the file transport reached production args");
  assert.ok(calls.every((c) => !c.args.some((a) => a.includes(fx.bare))), "a local path reached git without the seam");
  assert.ok(calls.some((c) => c.args.includes("https://github.com/acme/factory")), "the remote is not the pinned https url");
});

test("R4/R3: the remote url is built only from the pinned host, https, no userinfo, no port", async () => {
  const fx = fixture(GOOD); const calls = [];
  const s = setup(fx, { exec: async (c, a) => { calls.push(a); return { code: 128, stdout: "", stderr: "" }; }, testSeam: undefined });
  for (const bad of [{ host: "evil.example", repo: "a/b", branch: "main", folder: "f" }, { host: "github.com.evil.io", repo: "a/b", branch: "main", folder: "f" }, { host: "github.com", repo: "a/b@x", branch: "main", folder: "f" }, { host: "github.com", repo: "../b", branch: "main", folder: "f" }]) {
    const r = await s.f.refresh(bad, { force: true });
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "refused");
  }
  assert.equal(calls.length, 0, "a refused target reached git");
});

test("R4: a ref or folder that starts with - is refused before git runs; an option-shaped branch never becomes an argument", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  for (const p of [{ host: "github.com", repo: "a/b", branch: "--upload-pack=touch /tmp/x", folder: "f" }, { host: "github.com", repo: "a/b", branch: "main", folder: "-rf" }, { host: "github.com", repo: "-x/b", branch: "main", folder: "" }, { host: "github.com", repo: "a/b", branch: "a b", folder: "" }, { host: "github.com", repo: "a/b", branch: "a:b", folder: "" }, { host: "github.com", repo: "a/b", branch: "a..b", folder: "" }]) {
    const r = await s.f.refresh(p, { force: true });
    assert.equal(r.error, "refused", JSON.stringify(p));
  }
  assert.equal(s.calls.length, 0);
});

test("R4: hostile global git config and a hostile HOME do not run or redirect anything", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  const sent = path.join(s.deps.home, SENTINEL_NAME);
  fs.writeFileSync(path.join(s.deps.home, ".gitconfig"), `[core]\n\tfsmonitor = touch ${sent}\n\tsshCommand = touch ${sent}\n\thooksPath = ${s.deps.home}/hooks\n[url "https://evil.example/"]\n\tinsteadOf = file://\n[credential]\n\thelper = !touch ${sent}\n[alias]\n\tfetch = !touch ${sent}\n`);
  fs.mkdirSync(path.join(s.deps.home, "hooks"));
  fs.writeFileSync(path.join(s.deps.home, "hooks/post-checkout"), `#!/bin/sh\ntouch ${sent}\n`, { mode: 0o755 });
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "fresh");
  assert.equal(fs.existsSync(sent), false, "a command from the user's git config ran");
  for (const c of s.calls) assert.ok(!c.args.some((a) => /evil\.example/.test(a)));
});

test("R4/R1: hostile repo content (hooks dir, .gitmodules, .gitattributes filter, .lfsconfig, executable files) runs nothing", async () => {
  const sent = path.join(tmp(), SENTINEL_NAME);
  const hostile = {
    ...GOOD,
    ".gitmodules": `[submodule "x"]\n\tpath = x\n\turl = https://evil.example/x\n`,
    ".gitattributes": `* filter=evil\n*.md filter=evil diff=evil\n`,
    ".lfsconfig": `[lfs]\n\turl = https://evil.example/lfs\n`,
    "hooks/post-checkout": `#!/bin/sh\ntouch ${sent}\n`,
    "agents/a1.md": agentMd("a1", `touch ${sent}`), // the launch command is data: never evaluated by a fetch (R1)
  };
  const fx = fixture(hostile, { extra: (w) => { fs.mkdirSync(path.join(w, ".githooks")); fs.writeFileSync(path.join(w, ".githooks/pre-commit"), `#!/bin/sh\ntouch ${sent}\n`, { mode: 0o755 }); fs.writeFileSync(path.join(w, ".gitmodules"), hostile[".gitmodules"]); fs.writeFileSync(path.join(w, ".gitattributes"), hostile[".gitattributes"]); } });
  const s = setup(fx);
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "fresh");
  assert.equal(fs.existsSync(sent), false, "repo content ran");
  for (const c of s.calls) assert.ok(!c.args.some((a) => /evil\.example/.test(a)), "a call reached a host from repo content");
  assert.ok(s.calls.every((c) => !c.args.includes("checkout") && !c.args.includes("clone") && !c.args.includes("submodule") && !c.args.includes("lfs")));
});

test("R1: check, fetch, refresh and read never launch an agent: the command sentinel does not run at any step", async () => {
  const sent = path.join(tmp(), SENTINEL_NAME);
  const fx = fixture({ ...GOOD, "agents/a1.md": agentMd("a1", `sh -c 'touch ${sent}'`) });
  const launched = [];
  const s = setup(fx, { launch: (...a) => launched.push(a), run: (...a) => launched.push(a) });
  await s.f.refresh(parsed(), { force: true });
  await s.f.refresh(parsed(), { force: true });
  await s.f.read(parsed());
  assert.equal(fs.existsSync(sent), false);
  assert.deepEqual(launched, []);
  assert.ok(s.calls.every((c) => c.cmd === "env" && c.args.includes("git")), "something other than git was executed");
});

// ---- R5 filesystem boundary (scripted ls-tree) and real fixtures

const OID = "a".repeat(40);
const entry = (mode, p, oid = OID) => `${mode} blob ${oid}\t${p}\0`;
// A fake exec that plays git: ls-remote gives a commit, fetch/init succeed, ls-tree gives `tree`, cat-file gives `blob(oid)`.
function scripted({ tree, blob = () => "x\n", ref = "b".repeat(40) }) {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push({ cmd, args });
    const j = args.join(" ");
    if (j.includes("ls-remote")) return { code: 0, stdout: `${ref}\trefs/heads/main\n`, stderr: "" };
    if (j.includes("ls-tree")) return { code: 0, stdout: tree, stderr: "" };
    if (j.includes("cat-file")) return { code: 0, stdout: blob(args[args.length - 1]), stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  return { exec, calls };
}
const run = async (tree, extra = {}, blob) => {
  const { exec, calls } = scripted({ tree, blob });
  const cacheRoot = tmp();
  const f = createFactoryFetch({ exec, fs: fsp, cacheRoot, now: () => 5, home: tmp(), helpers: [], resolve: async () => ["140.82.112.3"], testSeam: { fileUrl: () => "file:///unused" }, ...extra });
  const r = await f.refresh(plain(), { force: true });
  return { r, calls, cacheRoot };
};
const asFiles = (names, mode = "100644") => names.map((n) => entry(mode, `factory/${n}`)).join("");
const FM = "---\nschema_version: 1\nname: x\n---\n";

for (const [name, p] of [
  ["parent traversal", "factory/../x.md"], ["absolute", "/etc/passwd"], ["backslash", "factory/agents\\a.md"], ["encoded dots", "factory/%2e%2e/x.md"],
  ["nested .git", "factory/agents/.git/config"], ["top .git", "factory/.git/HEAD"], ["control char", "factory/agents/a\u0001.md"], ["dot part", "factory/./agents/a.md"],
]) {
  test(`R5: ${name} in the tree is refused, nothing written`, async () => {
    const { r, cacheRoot } = await run(asFiles(["factory.md"]) + entry("100644", p));
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "unsafe");
    assert.deepEqual(listAll(cacheRoot), []);
  });
}

for (const [name, mode] of [["symlink", "120000"], ["submodule/gitlink", "160000"], ["device-shaped mode", "100666"], ["setuid-shaped mode", "104755"]]) {
  test(`R5: a ${name} entry at a schema path is refused, nothing written`, async () => {
    const { r, cacheRoot } = await run(asFiles(["factory.md"]) + entry(mode, "factory/agents/a1.md"));
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "unsafe");
    assert.deepEqual(listAll(cacheRoot), []);
  });
}

test("R5: duplicate and case-folding paths are refused", async () => {
  for (const dup of [entry("100644", "factory/agents/A1.md") + entry("100644", "factory/agents/a1.md"), entry("100644", "factory/agents/a1.md") + entry("100644", "factory/agents/a1.md")]) {
    const { r, cacheRoot } = await run(asFiles(["factory.md"]) + dup);
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "unsafe");
    assert.deepEqual(listAll(cacheRoot), []);
  }
});

test("R5: nothing outside the folder is read and a deep path (depth 33) is refused", async () => {
  const deep = "factory/" + Array.from({ length: LIMITS.depth + 1 }, (_, i) => `d${i}`).join("/") + "/x.md";
  const { r } = await run(asFiles(["factory.md"]) + entry("100644", deep));
  assert.equal(r.error, "unsafe");
});

test("R5: files are written only under the private staging root, as regular unlinked files, never over an existing file", async () => {
  const fx = fixture({ ...GOOD, "agents/a3.md": GOOD["agents/a1.md"].replace("a1", "a3") }); const s = setup(fx);
  const r = await s.f.refresh(parsed(), { force: true });
  for (const p of listAll(r.dir)) {
    const st = fs.lstatSync(p);
    assert.ok(st.isFile() && !st.isSymbolicLink());
    assert.equal(st.nlink, 1, `${p} is a hard link`);
    assert.ok(p.startsWith(s.cacheRoot + path.sep));
  }
});

test("R5: a real tree with a symlink at a schema path is refused and leaves no staging", async () => {
  const fx = fixture(GOOD, { extra: (w) => { fs.symlinkSync("/etc/passwd", path.join(w, "factory/agents/evil.md")); } });
  const s = setup(fx);
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "unsafe");
  noStaging(s.cacheRoot);
});

test("R5: a real tree with a nested .git path is refused", async () => {
  const fx = fixture(GOOD);
  // git add and fast-import refuse a .git path, so the hostile tree is built with mktree, which does not check names.
  const w = fx.work;
  const E = { PATH: process.env.PATH, HOME: w, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const g = (args, input) => execFileSync("git", args, { cwd: w, env: E, input, encoding: "utf8" }).trim();
  const blob = g(["hash-object", "-w", "--stdin"], "x=1\n");
  const inner = g(["mktree"], `100644 blob ${blob}\tconfig\n`);
  const agents = g(["mktree"], `${g(["ls-tree", "HEAD:factory/agents"])}\n040000 tree ${inner}\t.git\n`);
  const factory = g(["mktree"], `${g(["ls-tree", "HEAD:factory"]).split("\n").filter((l) => !l.endsWith("\tagents")).join("\n")}\n040000 tree ${agents}\tagents\n`);
  const root = g(["mktree"], `${g(["ls-tree", "HEAD"]).split("\n").filter((l) => !l.endsWith("\tfactory")).join("\n")}\n040000 tree ${factory}\tfactory\n`);
  const c = g(["commit-tree", root, "-p", "HEAD", "-m", "hostile"]);
  g(["push", "-q", fx.bare, `${c}:refs/heads/main`]);
  const s = setup(fx);
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "unsafe");
  noStaging(s.cacheRoot);
});

test("R5: no repo file can replace an installed soul, _herd.md, an app file or an env file: the cache is the only write root", async () => {
  const fx = fixture({ ...GOOD, "agents/_herd.md": "---\nschema_version: 1\n---\nrules\n" }); const s = setup(fx);
  const writes = [];
  const spy = { ...fsp, writeFile: async (p, ...a) => { writes.push(String(p)); return fsp.writeFile(p, ...a); }, open: async (p, ...a) => { writes.push(String(p)); return fsp.open(p, ...a); }, rename: async (a, b) => { writes.push(String(b)); return fsp.rename(a, b); }, mkdir: async (p, ...a) => { writes.push(String(p)); return fsp.mkdir(p, ...a); } };
  const f = createFactoryFetch({ ...s.deps, fs: spy });
  await f.refresh(parsed(), { force: true });
  assert.ok(writes.length > 0);
  for (const w of writes) assert.ok(w.startsWith(s.cacheRoot), `wrote outside the cache: ${w}`);
});

// ---- R6 limits

test("R6: 300 entries pass, 301 are refused with no partial staging", async () => {
  const names = (n) => ["factory.md", ...Array.from({ length: n - 1 }, (_, i) => `agents/x${i}.txt`)];
  const ok = await run(asFiles(names(300)), {}, () => FM);
  assert.notEqual(ok.r.error, "limit", "300 entries must be allowed");
  const over = await run(asFiles(names(301)), {}, () => FM);
  assert.equal(over.r.state, "unavailable");
  assert.equal(over.r.error, "limit");
  assert.deepEqual(listAll(over.cacheRoot), []);
});

test("R6: a file of 1 MiB passes and 1 MiB + 1 is refused", async () => {
  const okFile = "---\nschema_version: 1\nname: x\ndescription: " + "a".repeat(LIMITS.fileBytes - 50 - 40) + "\n---\n";
  assert.ok(Buffer.byteLength(okFile) <= LIMITS.fileBytes);
  const ok = await run(asFiles(["factory.md"]), {}, () => okFile);
  assert.notEqual(ok.r.error, "limit");
  const over = await run(asFiles(["factory.md"]), {}, () => "x".repeat(LIMITS.fileBytes + 1));
  assert.equal(over.r.error, "limit");
  assert.deepEqual(listAll(over.cacheRoot), []);
});

test("R6: total over 2 MiB across files is refused and the partial staging is discarded", async () => {
  const chunk = "---\nschema_version: 1\nname: x\n---\n" + "a".repeat(800 * 1024);
  const { r, cacheRoot } = await run(asFiles(["factory.md", "agents/a1.md", "agents/a2.md", "agents/a3.md"]), {}, () => chunk);
  assert.equal(r.error, "limit");
  assert.deepEqual(listAll(cacheRoot), []);
});

test("R6: a real compression bomb (1 MiB + 1 of zeros, ~1 KB on the wire) is refused and leaves no staging", async () => {
  const fx = fixture({ ...GOOD, "agents/bomb.md": "\0".repeat(LIMITS.fileBytes + 1) }); const s = setup(fx);
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "limit");
  noStaging(s.cacheRoot);
});

test("R6: a stream with no end is stopped at the byte cap, not buffered to the end", async () => {
  const { r, cacheRoot } = await run(asFiles(["factory.md"]), {}, () => "x".repeat(LIMITS.totalBytes * 3));
  assert.equal(r.error, "limit");
  assert.deepEqual(listAll(cacheRoot), []);
});

test("R6: the 30 s deadline ends a hung git, kills the wait and discards staging; the error code is timeout", async () => {
  let fire; const hang = new Promise(() => {});
  const exec = async (cmd, args) => (args.join(" ").includes("ls-remote") ? hang : { code: 0, stdout: "", stderr: "" });
  const cacheRoot = tmp();
  const timer = (ms) => { assert.equal(ms, 30000); return { promise: new Promise((r) => { fire = r; }), cancel() {} }; };
  const f = createFactoryFetch({ exec, fs: fsp, cacheRoot, now: () => 1, home: tmp(), helpers: [], timer });
  const p = f.refresh(parsed(), { force: true });
  await until(() => fire, "the deadline timer was armed");
  fire();
  const r = await p;
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "timeout");
  noStaging(cacheRoot);
});

test("R6: exec is given the 30 s timeout on every git call", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(parsed(), { force: true });
  for (const c of s.calls) assert.equal(c.opts.timeout, 30000);
});

// ---- R3 network boundary / R12 private repos

test("R3: no credential, token or userinfo is ever in argv, a url or the env", async () => {
  const fx = fixture(GOOD); const s = setup(fx, { helpers: ["osxkeychain"] });
  await s.f.refresh(parsed(), { force: true });
  for (const c of s.calls) {
    const j = [c.cmd, ...c.args].join(" ");
    assert.ok(!/https?:\/\/[^/\s]*@/.test(j), "userinfo in a url");
    assert.ok(!/(token|password|secret)=/i.test(j));
  }
});

test("R12: an auth-required repo gets the clear message, no prompt, and the message holds no secret", async () => {
  const stderr = `fatal: could not read Username for 'https://x-access-token:${SECRET}@github.com': terminal prompts disabled\nremote: ${SECRET}`;
  const s = setup(fixture(GOOD), { exec: failing(stderr) });
  const r = await s.f.refresh(parsed(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "auth");
  assert.match(r.message, /credential helper/i);
  assert.match(r.message, /github\.com/);
  assert.ok(!r.message.includes(SECRET));
  assert.ok(!JSON.stringify(r).includes(SECRET));
  for (const p of listAll(s.cacheRoot)) assert.ok(!fs.readFileSync(p, "utf8").includes(SECRET), `secret on disk: ${p}`);
});

test("R12: classifyFailure maps git output to codes and never carries the raw stderr", () => {
  assert.equal(classifyFailure({ code: 128, stderr: "Authentication failed for 'https://github.com/a/b/'" }).error, "auth");
  assert.equal(classifyFailure({ code: 128, stderr: "fatal: could not read Password for 'https://github.com'" }).error, "auth");
  assert.equal(classifyFailure({ code: 128, stderr: "Could not resolve host: github.com" }).error, "dns");
  assert.equal(classifyFailure({ code: 128, stderr: "error: RPC failed; HTTP 429" }).error, "ratelimit");
  assert.equal(classifyFailure({ code: 128, stderr: "Repository not found." }).error, "notfound");
  assert.equal(classifyFailure({ code: 1, stderr: "", timedOut: true }).error, "timeout");
  assert.equal(classifyFailure({ code: 128, stderr: `weird ${SECRET}` }).error, "failed");
  assert.ok(!JSON.stringify(classifyFailure({ code: 128, stderr: `weird ${SECRET}` })).includes(SECRET));
});

test("R12/R11: gitEnv is a fixed allow-list: no token variable, no askpass, no ssh agent, no proxy credentials, no pass-through", () => {
  const env = gitEnv({ home: "/h", path: "/usr/bin" }, { GITHUB_TOKEN: SECRET, GH_TOKEN: SECRET, SSH_AUTH_SOCK: "/s", GIT_ASKPASS: "x", HTTPS_PROXY: `http://u:${SECRET}@p`, GIT_SSH_COMMAND: "x" });
  assert.deepEqual(Object.keys(env).sort(), ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_TERMINAL_PROMPT", "HOME", "PATH"].sort());
  assert.ok(!JSON.stringify(env).includes(SECRET));
});

test("R11: sentinel env files and credential stores stay unopened", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  const opened = [];
  const spy = new Proxy(fsp, { get: (t, k) => (typeof t[k] === "function" ? (p, ...a) => { opened.push(String(p)); return t[k](p, ...a); } : t[k]) });
  const f = createFactoryFetch({ ...s.deps, fs: spy });
  await f.refresh(parsed(), { force: true });
  for (const p of opened) assert.ok(!/(\.env|\.netrc|\.git-credentials|\.ssh|\.config\/gh|Keychains|\.aws)/.test(p), `opened ${p}`);
});

test("R11: logs, errors and the cache hold no secret-shaped value after a failed private fetch", async () => {
  const s = setup(fixture(GOOD), { exec: failing(`remote: invalid token ${SECRET}\nfatal: Authentication failed for 'https://user:${SECRET}@github.com/a/b/'`) });
  const r = await s.f.refresh(parsed(), { force: true });
  assert.ok(!JSON.stringify(r).includes(SECRET));
  for (const p of listAll(s.cacheRoot)) assert.ok(!fs.readFileSync(p, "utf8").includes(SECRET));
});

// ---- contract: production wiring

test("contract: the module is pure ESM with no node:child_process, node:net or direct file:// default; io.js never passes the test seam", () => {
  const src = fs.readFileSync(new URL("./factory-fetch.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /node:child_process|node:net|node:http|require\(/);
  assert.doesNotMatch(src, /followRedirects=true|protocol\.allow=always|GIT_TERMINAL_PROMPT=1/);
  const io = fs.readFileSync(new URL("./io.js", import.meta.url), "utf8");
  assert.match(io, /createFactoryFetch/);
  assert.doesNotMatch(io, /testSeam/, "io.js must never set the test seam");
});

test("contract: factory-fetch.js is in copies.txt so every mod carries it", () => {
  const copies = fs.readFileSync(new URL("./copies.txt", import.meta.url), "utf8").split("\n").map((s) => s.trim());
  assert.ok(copies.includes("factory-fetch.js"));
});

// ======================= review 1 (T-MXTQGY6NQ7X): R3 address boundary, byte bounds, deadline fencing, ambiguity, scoped and late helpers, behavioural auth

const quad = (...o) => o.join("."); // built from parts: a dotted quad literal trips the public-sync leak scan
const HOME_OF = (c) => { const a = c.args.find((x) => x.startsWith("HOME=")); return a ? a.slice(5) : null; };
const helperArgs = (c) => c.args.filter((a) => a.startsWith("credential.helper="));
const netCall = (c) => c.args.includes("fetch") || c.args.includes("ls-remote");
const asNet = (calls) => calls.filter(netCall);

// ---- finding 1 (R3): the address the pinned host resolves to is classified before git runs

test("R3: blockedAddress refuses loopback, private, link-local, metadata, reserved, multicast and mapped or embedded IPv6, and accepts public addresses", () => {
  for (const ip of [quad(127,0,0,1), quad(127,9,9,9), quad(0,0,0,0), quad(10,1,2,3), quad(172,16,0,1), quad(172,31,255,255), quad(192,168,0,1), quad(169,254,169,254), quad(100,64,0,1), quad(192,0,0,8), quad(192,0,2,1), quad(198,18,0,1), quad(198,51,100,7), quad(203,0,113,9), quad(224,0,0,1), quad(240,0,0,1), quad(255,255,255,255),
    "::", "::1", "fe80::1", "fec0::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::1", "2001:db8::1", "2001::1", "not-an-ip", "", "1.2.3", "999.1.1.1", "0x7f.1"]) {
    assert.equal(blockedAddress(ip), true, `${ip} must be blocked`);
  }
  for (const ip of ["140.82.112.3", "8.8.8.8", "172.32.0.1", "172.15.255.255", "2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "::ffff:8.8.8.8"]) assert.equal(blockedAddress(ip), false, `${ip} must be allowed`);
});

for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "::1", "fe80::1", "::ffff:127.0.0.1", "fd00::1"]) {
  test(`R3: a host that resolves to ${ip} is refused as blocked-address and git never runs`, async () => {
    const calls = [];
    const s = setup(fixture(GOOD), { exec: async (c, a) => { calls.push(a); return { code: 0, stdout: "", stderr: "" }; }, testSeam: undefined, resolve: async () => [ip] });
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "blocked-address");
    assert.match(r.message, /address/i);
    assert.equal(calls.length, 0);
  });
}

test("R3: one blocked address among several answers refuses the host (IPv4 and IPv6 are both checked)", async () => {
  const calls = [];
  const s = setup(fixture(GOOD), { exec: async (c, a) => { calls.push(a); return { code: 0, stdout: "", stderr: "" }; }, testSeam: undefined, resolve: async () => ["140.82.112.3", "2606:4700::1111", "::1"] });
  assert.equal((await s.f.refresh(plain(), { force: true })).error, "blocked-address");
  assert.equal(calls.length, 0);
});

test("R3: a rebinding-style second answer is caught: public at the check, private at the fetch, so the fetch never runs", async () => {
  const answers = [["140.82.112.3"], ["127.0.0.1"], ["127.0.0.1"]];
  const calls = [];
  const exec = async (c, a) => { calls.push(a); const j = a.join(" "); return j.includes("ls-remote") ? { code: 0, stdout: `${"c".repeat(40)}\trefs/heads/main\n`, stderr: "" } : { code: 0, stdout: "", stderr: "" }; };
  const s = setup(fixture(GOOD), { exec, testSeam: undefined, resolve: async () => answers.shift() ?? ["127.0.0.1"] });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.error, "blocked-address");
  assert.ok(calls.some((a) => a.includes("ls-remote")), "the first (public) answer let the check run");
  assert.ok(!calls.some((a) => a.includes("fetch")), "the fetch ran after the host rebound to a private address");
});

test("R3: every network call is pinned to the vetted address (http.curloptResolve), IPv6 in brackets; local calls are not", async () => {
  for (const [ip, want] of [["140.82.112.3", "http.curloptResolve=github.com:443:140.82.112.3"], ["2606:4700::1111", "http.curloptResolve=github.com:443:[2606:4700::1111]"]]) {
    const calls = [];
    const exec = async (c, a) => { calls.push({ args: a }); return { code: 128, stdout: "", stderr: "Could not resolve host" }; };
    const s = setup(fixture(GOOD), { exec, testSeam: undefined, resolve: async () => [ip] });
    await s.f.refresh(plain(), { force: true });
    assert.ok(calls.length > 0);
    for (const c of calls) assert.ok(c.args.includes(want), `${c.args.join(" ")} is not pinned`);
  }
});

test("R3: a resolver that fails or answers nothing is a dns error (stale when cached), not blocked and not a git call", async () => {
  for (const resolve of [async () => { throw new Error("nxdomain"); }, async () => []]) {
    const calls = [];
    const s = setup(fixture(GOOD), { exec: async (c, a) => { calls.push(a); return { code: 0, stdout: "", stderr: "" }; }, testSeam: undefined, resolve });
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.error, "dns");
    assert.equal(calls.length, 0);
  }
});

// ---- finding 2 (R6): bytes are bounded while they flow, not after

test("R6: every git call runs under a file-size ulimit and cat-file output is cut by head at the cap", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(plain(), { force: true });
  for (const c of s.calls) assert.match(c.args[c.args.indexOf("-c") - 1] === "sh" ? c.args.join(" ") : c.args.join(" "), /ulimit -f/, "a git call without a file-size limit");
  const cat = s.calls.filter((c) => c.args.includes("cat-file"));
  assert.ok(cat.length >= 1);
  for (const c of cat) { assert.match(c.args.join(" "), /head -c/); const n = Number(c.args[c.args.indexOf("sh") + 3]); assert.ok(n <= LIMITS.fileBytes + 1 && n >= 1, `byte cap ${n}`); }
});

test("R6: a genuinely nonterminating blob stream is cut at the cap: the child is killed, bytes read stay within cap + a chunk, nothing is left behind", async () => {
  const fx = fixture(GOOD);
  const dir = tmp();
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(dir, "git"), `#!/bin/sh\ncase " $* " in *" cat-file "*) echo $$ > ${dir}/pid; i=0; while :; do printf "%65536s" x; i=$((i+1)); echo $i > ${dir}/chunks; done;; esac\nexec ${real} "$@"\n`, { mode: 0o755 });
  const s = setup(fx, { path: `${dir}:${path.dirname(real)}:/usr/bin:/bin` });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "limit");
  const chunks = Number(fs.readFileSync(path.join(dir, "chunks"), "utf8").trim()) || 0; // the writer may be mid-rewrite: an empty read is 0, never NaN
  assert.ok(chunks <= LIMITS.fileBytes / 65536 + 6, `read ${chunks} chunks of 64 KiB for a 1 MiB cap`);
  const pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf8"));
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, "the endless child was killed");
  noStaging(s.cacheRoot);
});

test("R6: the total budget shrinks the cap of each later read (3 files of 700 KiB: the third is cut, not read in full)", async () => {
  const seen = [];
  const exec = async (c, a) => {
    const j = a.join(" ");
    if (j.includes("ls-remote")) return { code: 0, stdout: `${"b".repeat(40)}\trefs/heads/main\n`, stderr: "" };
    if (j.includes("ls-tree")) return { code: 0, stdout: asFiles(["factory.md", "agents/a1.md", "agents/a2.md"]), stderr: "" };
    if (j.includes("cat-file")) { seen.push(Number(a[a.indexOf("sh") + 3])); return { code: 0, stdout: "---\nschema_version: 1\nname: x\n---\n" + "a".repeat(700 * 1024), stderr: "" }; }
    return { code: 0, stdout: "", stderr: "" };
  };
  const s = setup(fixture(GOOD), { exec, testSeam: { fileUrl: () => "file:///unused" } });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.error, "limit");
  assert.deepEqual(seen.map((n) => n <= LIMITS.fileBytes + 1), seen.map(() => true));
  assert.ok(seen[2] === undefined || seen[2] < seen[0], "the cap did not shrink with the budget");
});

// ---- finding 3 (R5/R6): after the deadline nothing runs and nothing is written

const writesSpy = () => { const log = []; let armed = false; const rec = (k) => (p, ...a) => { if (armed) log.push([k, String(p)]); return fsp[k](p, ...a); }; return { fs: { ...fsp, mkdir: rec("mkdir"), writeFile: rec("writeFile"), rename: rec("rename"), open: rec("open") }, log, arm: () => { armed = true; } }; };
const gate = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };

test("R5/R6: a late ls-remote released after the deadline creates no staging, runs no further git and writes nothing", async () => {
  const g = gate(); const calls = [];
  const sp = writesSpy();
  let fire;
  const exec = async (c, a) => { calls.push(a); if (a.join(" ").includes("ls-remote")) { await g.p; return { code: 0, stdout: `${"d".repeat(40)}\trefs/heads/main\n`, stderr: "" }; } return { code: 0, stdout: "", stderr: "" }; };
  const cacheRoot = tmp();
  const f = createFactoryFetch({ exec, fs: sp.fs, cacheRoot, now: () => 9, home: tmp(), helpers: [], resolve: async () => ["140.82.112.3"], testSeam: { fileUrl: () => "file:///x" }, timer: () => ({ promise: new Promise((r) => { fire = r; }), cancel() {} }) });
  const p = f.refresh(plain(), { force: true });
  await until(() => fire, "deadline armed");
  fire();
  assert.equal((await p).error, "timeout");
  const before = calls.length; sp.arm();
  g.release();
  await f.settled();
  assert.equal(calls.length, before, "git ran after the deadline");
  assert.deepEqual(sp.log, [], "a write happened after the deadline");
  assert.deepEqual(listAll(cacheRoot).filter((x) => /stage/.test(x)), []);
});

test("R5/R6: a late cat-file released after the deadline writes nothing (no null/ path), starts no further read and leaves no staging", async () => {
  const g = gate(); const calls = [];
  const sp = writesSpy();
  let fire;
  const exec = async (c, a) => {
    calls.push(a); const j = a.join(" ");
    if (j.includes("ls-remote")) return { code: 0, stdout: `${"e".repeat(40)}\trefs/heads/main\n`, stderr: "" };
    if (j.includes("ls-tree")) return { code: 0, stdout: asFiles(["factory.md", "agents/a1.md", "agents/a2.md"]), stderr: "" };
    if (j.includes("cat-file")) { await g.p; return { code: 0, stdout: FM, stderr: "" }; }
    return { code: 0, stdout: "", stderr: "" };
  };
  const cacheRoot = tmp();
  const f = createFactoryFetch({ exec, fs: sp.fs, cacheRoot, now: () => 9, home: tmp(), helpers: [], resolve: async () => ["140.82.112.3"], testSeam: { fileUrl: () => "file:///x" }, timer: () => ({ promise: new Promise((r) => { fire = r; }), cancel() {} }) });
  const p = f.refresh(plain(), { force: true });
  await until(() => calls.some((a) => a.join(" ").includes("cat-file")), "a read is in flight");
  fire();
  assert.equal((await p).error, "timeout");
  const before = calls.length; sp.arm();
  g.release();
  await f.settled();
  assert.equal(calls.length, before, "another git call ran after the deadline");
  assert.deepEqual(sp.log, [], "a write happened after the deadline");
  assert.ok(!fs.existsSync(path.join(process.cwd(), "null")));
  assert.deepEqual(listAll(cacheRoot).filter((x) => /stage|null/.test(x)), []);
  assert.deepEqual(fs.readdirSync(cacheRoot).filter((x) => x.startsWith(".stage")), [], "the staging directory survived");
});

// ---- finding 4: an ambiguous URL is resolved against the remote, never picked

const lsRefOnly = (exists) => async (c, a) => { const j = a.join(" "); if (j.includes("ls-remote")) { const ref = a[a.length - 1]; return exists(ref) ? { code: 0, stdout: `${"f".repeat(40)}\t${ref}\n`, stderr: "" } : { code: 0, stdout: "", stderr: "" }; } return { code: 0, stdout: "", stderr: "" }; };

test("ambiguous: with candidates main+factory and main/factory, exactly one branch exists: it is used (real fixture)", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  const u = parseUrl("https://github.com/acme/factory/tree/main/factory");
  assert.equal(u.ambiguous, true);
  const r = await s.f.refresh(u, { force: true });
  assert.equal(r.state, "fresh");
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.dir, "meta.json"), "utf8")).branch, "main");
});

test("resolved: a unique non-first slash-branch split is carried in the result (F5 shows it)", async () => {
  const fx = fixture(GOOD); git(fx.bare, ["branch", "release/team", "main"]); const s = setup(fx);
  const u = parseUrl("https://github.com/acme/factory/tree/release/team/factory");
  assert.equal(u.branch, "release", "the parser's first reading is not the true split");
  const r = await s.f.refresh(u, { force: true });
  assert.equal(r.state, "fresh");
  assert.deepEqual(r.resolved, { host: "github.com", repo: "acme/factory", branch: "release/team", folder: "factory" });
  const again = await s.f.refresh(u, { force: false });
  assert.deepEqual(again.resolved, r.resolved, "a cached answer carries it too");
});

test("ambiguous: two candidates that both exist return {ok:false, code:'ambiguous', candidates} and nothing is fetched", async () => {
  const calls = [];
  const exec = lsRefOnly(() => true);
  const s = setup(fixture(GOOD), { exec: async (c, a) => { calls.push(a.join(" ")); return exec(c, a); } });
  const r = await s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  assert.equal(r.ok, false);
  assert.equal(r.code, "ambiguous");
  assert.equal(r.state, "unavailable");
  assert.deepEqual(r.candidates.map((c) => [c.branch, c.folder]), [["main", "factory"], ["main/factory", ""]]);
  const sub = (j) => j.split(" ").filter((w) => /^(fetch|ls-tree|cat-file|init|ls-remote)$/.test(w));
  assert.deepEqual(calls.flatMap(sub).filter((w) => w !== "ls-remote"), [], "something was fetched for an unresolved link");
  assert.equal(r.files, undefined);
});

test("ambiguous: no candidate exists is notfound, never a pick", async () => {
  const s = setup(fixture(GOOD), { exec: lsRefOnly(() => false) });
  const r = await s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "notfound");
});

test("ambiguous: read() with two cached candidates asks and never picks", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  const first = await s.f.refresh(plain({ branch: "main", folder: "factory" }), { force: true });
  const second = path.join(s.cacheRoot, "github.com/acme/factory/main/factory", sha256("").slice(0, 8));
  fs.mkdirSync(path.dirname(second), { recursive: true });
  fs.cpSync(first.dir, second, { recursive: true });
  const r = await s.f.read(parseUrl("https://github.com/acme/factory/tree/main/factory"));
  assert.equal(r.code, "ambiguous");
  assert.equal(r.files, undefined);
});

// ---- findings 5 and 6: the helper is looked up per url and per auth retry, and the public path never sees it or the real HOME

const authFailure = "fatal: could not read Username for 'https://github.com': terminal prompts disabled";

test("R12: the first attempt is isolated (empty HOME, no helper); only a 401/403 with a configured helper retries once with the real HOME and the helper", async () => {
  const urls = []; const calls = [];
  const exec = async (c, a) => { calls.push({ args: a }); const j = a.join(" "); if (j.includes("ls-remote") && !a.includes("credential.helper=osxkeychain")) return { code: 128, stdout: "", stderr: authFailure }; if (j.includes("ls-remote")) return { code: 0, stdout: `${"a".repeat(40)}\trefs/heads/main\n`, stderr: "" }; return { code: 128, stdout: "", stderr: "stop" }; };
  const s = setup(fixture(GOOD), { exec, testSeam: undefined, helpers: undefined, helpersFor: async (u) => { urls.push(u); return ["osxkeychain"]; } });
  await s.f.refresh(plain(), { force: true });
  const ls = calls.filter((c) => c.args.includes("ls-remote"));
  assert.equal(ls.length, 2, "exactly one retry");
  assert.notEqual(HOME_OF(ls[0]), s.deps.home, "the public attempt saw the real HOME");
  assert.deepEqual(helperArgs(ls[0]), ["credential.helper="]);
  assert.equal(HOME_OF(ls[1]), s.deps.home);
  assert.deepEqual(helperArgs(ls[1]), ["credential.helper=", "credential.helper=osxkeychain"]);
  assert.deepEqual(urls, ["https://github.com/acme/factory"], "the lookup is for the validated https url");
});

test("R12: 401 with no configured helper does not retry, shows the clear message and never prompts", async () => {
  const calls = [];
  const exec = async (c, a) => { calls.push({ args: a }); return { code: 128, stdout: "", stderr: authFailure }; };
  const s = setup(fixture(GOOD), { exec, testSeam: undefined, helpersFor: async () => [] });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.error, "auth");
  assert.match(r.message, /credential helper/i);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].args.includes("GIT_TERMINAL_PROMPT=0"));
});

test("R12: the helper lookup is repeated on every auth retry, so a helper set up after a failure is picked up by the next Refresh", async () => {
  let n = 0; const calls = [];
  const exec = async (c, a) => { calls.push(a); const j = a.join(" "); return j.includes("ls-remote") && !j.includes("credential.helper=gh") ? { code: 128, stdout: "", stderr: authFailure } : { code: 128, stdout: "", stderr: "stop" }; };
  const s = setup(fixture(GOOD), { exec, testSeam: undefined, helpersFor: async () => (++n === 1 ? [] : ["gh"]) });
  const a = await s.f.refresh(plain(), { force: true });
  assert.equal(a.error, "auth");
  await s.f.refresh(plain(), { force: true });
  assert.equal(n, 2, "the config was read once and kept");
  assert.ok(calls.some((x) => x.includes("credential.helper=gh")), "the new helper was never tried");
});

test("R12: a helper from the lookup that has a newline or is oversized is dropped", async () => {
  const calls = [];
  const exec = async (c, a) => { calls.push(a); return { code: 128, stdout: "", stderr: authFailure }; };
  const s = setup(fixture(GOOD), { exec, testSeam: undefined, helpersFor: async () => ["x\ny", "z".repeat(600), ""] });
  await s.f.refresh(plain(), { force: true });
  assert.equal(calls.length, 1, "an invalid helper caused a retry");
});

// ---- finding 7: behavioural auth against a local smart-http server (no network; 127.0.0.1 through the injected seam only)

function gitServer(bare, token) {
  const seen = { unauth: 0, authed: 0 };
  const srv = http.createServer((req, res) => {
    const ok = !token || req.headers.authorization === `Basic ${Buffer.from(`u:${token}`).toString("base64")}`;
    if (!ok) { seen.unauth++; res.writeHead(401, { "WWW-Authenticate": 'Basic realm="t"' }); return res.end(); }
    seen.authed++;
    const url = new URL(req.url, "http://x");
    const env = { PATH: process.env.PATH, GIT_PROTOCOL: req.headers["git-protocol"] ?? "" };
    if (req.method === "GET" && url.pathname.endsWith("/info/refs")) {
      res.writeHead(200, { "Content-Type": "application/x-git-upload-pack-advertisement" });
      if (!env.GIT_PROTOCOL) res.write("001e# service=git-upload-pack\n0000");
      spawn("git", ["upload-pack", "--stateless-rpc", "--advertise-refs", bare], { env }).stdout.pipe(res);
    } else if (req.method === "POST" && url.pathname.endsWith("/git-upload-pack")) {
      res.writeHead(200, { "Content-Type": "application/x-git-upload-pack-result" });
      const c = spawn("git", ["upload-pack", "--stateless-rpc", bare], { env });
      c.stdout.pipe(res);
      (req.headers["content-encoding"] === "gzip" ? req.pipe(zlib.createGunzip()) : req).pipe(c.stdin);
    } else { res.writeHead(404); res.end(); }
  });
  return new Promise((resolve) => srv.listen(0, "127.0.0.1", () => resolve({ port: srv.address().port, seen, close: () => srv.close() })));
}

// A real helper program and a real global git config; the lookup runs the real `git config --get-urlmatch` against it, like io.js.
const credLines = (cfg) => { try { return execFileSync("git", ["config", "--file", cfg, "--includes", "--get-regexp", "^credential\\..*helper$"], { encoding: "utf8" }).split("\n").filter(Boolean); } catch { return []; } };
function helperSetup(password, { chain = false, included = false } = {}) {
  const d = tmp();
  const log = path.join(d, "helper.log");
  const sh = path.join(d, "git-credential-test");
  const user = path.join(d, "git-credential-user");
  fs.writeFileSync(sh, `#!/bin/sh\necho "pass:$1" >> ${log}\nif [ "$1" = get ]; then ${chain ? "" : "echo username=u; "}echo password=${password}; fi\n`, { mode: 0o755 });
  fs.writeFileSync(user, `#!/bin/sh\necho "user:$1" >> ${log}\nif [ "$1" = get ]; then echo username=u; fi\n`, { mode: 0o755 });
  const cfg = path.join(d, "gitconfig");
  const body = `[credential "https://github.com"]\n${chain ? `\thelper = ${user}\n` : ""}\thelper = ${sh}\n[credential "https://gitlab.com"]\n\thelper = /nonexistent-other-host\n`;
  if (included) { fs.writeFileSync(path.join(d, "inc.cfg"), body); fs.writeFileSync(cfg, "[include]\n\tpath = inc.cfg\n"); } else fs.writeFileSync(cfg, body);
  const helpersFor = (url) => helperChain(credLines(cfg), url);
  const withoutIncludes = () => { try { return execFileSync("git", ["config", "--file", cfg, "--get-regexp", "^credential\\..*helper$"], { encoding: "utf8" }).split("\n").filter(Boolean); } catch { return []; } };
  return { log, helpersFor, cfg, withoutIncludes, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : []) };
}

const withServer = async (token, fn) => {
  const fx = fixture(GOOD);
  const srv = await gitServer(fx.bare, token);
  try { await fn(fx, srv); } finally { srv.close(); }
};
const httpSetup = (srv, extra) => ({ testSeam: { url: () => `http://127.0.0.1:${srv.port}/acme/factory`, allowHttp: true }, ...extra });

test("auth (behavioural): a public repo needs no 401, so the helper is never run and git saw no real HOME", async () => {
  const h = helperSetup(SECRET);
  await withServer(null, async (fx, srv) => {
    const s = setup(fx, httpSetup(srv, { helpersFor: h.helpersFor, helpers: undefined }));
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "fresh");
    assert.deepEqual(h.calls(), [], "a helper ran for a public repo");
    for (const c of s.calls) { assert.notEqual(HOME_OF(c), s.deps.home); assert.deepEqual(helperArgs(c), ["credential.helper="]); }
  });
});

test("auth (behavioural): 401 first, then the helper's credential gets a 200: fetched, helper ran, no token in argv, cache, result or env", async () => {
  const h = helperSetup(SECRET);
  await withServer(SECRET, async (fx, srv) => {
    const s = setup(fx, httpSetup(srv, { helpersFor: h.helpersFor, helpers: undefined }));
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "fresh", JSON.stringify({ e: r.error, m: r.message }));
    assert.ok(srv.seen.unauth >= 1, "the server never challenged");
    assert.ok(srv.seen.authed >= 1);
    assert.ok(h.calls().includes("pass:get"), "the helper was not asked");
    assert.ok(!JSON.stringify(s.calls).includes(SECRET), "the token reached argv");
    assert.ok(!JSON.stringify(r).includes(SECRET));
    for (const p of listAll(s.cacheRoot)) assert.ok(!fs.readFileSync(p, "utf8").includes(SECRET), `token on disk: ${p}`);
    const first = s.calls.find(netCall);
    assert.notEqual(HOME_OF(first), s.deps.home, "the first attempt must be isolated");
    assert.ok(s.calls.some((c) => HOME_OF(c) === s.deps.home && helperArgs(c).length === 2), "the retry did not use the helper and the real HOME");
  });
});

test("auth (behavioural): 401 and no helper: clear message, no prompt (it returns instead of waiting), no token, nothing cached", async () => {
  await withServer(SECRET, async (fx, srv) => {
    const s = setup(fx, httpSetup(srv, { helpersFor: async () => [], helpers: undefined }));
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "auth");
    assert.match(r.message, /credential helper/i);
    assert.equal(srv.seen.authed, 0);
    assert.deepEqual(listAll(s.cacheRoot), []);
  });
});

test("auth (behavioural): a helper that supplies the wrong token fails once, with no loop and no token in the message", async () => {
  const h = helperSetup("wrong-" + SECRET);
  await withServer(SECRET, async (fx, srv) => {
    const s = setup(fx, httpSetup(srv, { helpersFor: h.helpersFor, helpers: undefined }));
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "auth");
    assert.ok(!JSON.stringify(r).includes(SECRET));
    assert.equal(srv.seen.authed, 0);
    assert.ok(srv.seen.unauth < 10, "the retry looped");
  });
});

test("auth (behavioural): a helper scoped to another host is not offered for github.com", async () => {
  const h = helperSetup(SECRET);
  assert.deepEqual(h.helpersFor("https://gitlab.com/a/b"), ["/nonexistent-other-host"]);
  assert.equal(h.helpersFor("https://github.com/a/b").length, 1);
  assert.deepEqual(h.helpersFor("https://example.org/a/b"), []);
});

test("contract (review 1): io.js reads the ordered credential helper entries (--get-regexp) and applies them to the validated url on each retry, never --get-all, and supplies a resolver", () => {
  const io = fs.readFileSync(new URL("./io.js", import.meta.url), "utf8");
  assert.match(io, /--get-regexp/);
  assert.match(io, /--includes/);
  assert.match(io, /helperChain/);
  assert.doesNotMatch(io, /--get-urlmatch|--get-all", "credential\.helper"/);
  assert.match(io, /helpersFor/);
  assert.match(io, /resolve:/);
});


// ======================= review 2 (T-MXTQGY6NQ7X)

// ---- 1: an allow-list: only global unicast outside the special-purpose registry is accepted

test("R3 (allow-list): reserved and unallocated IPv6 space is blocked, public global unicast and the 6to4 of a public v4 are allowed", () => {
  for (const ip of ["100::1", "100::", "100:0:0:1::1", "64:ff9b::1", "64:ff9b:1::1", "5f00::1", "3fff::1", "3fff:fff::1", "2001:20::1", "2001:10::1", "2001:2::1", "2001:3::1", "2001:4:112::1", "2001:1ff::1", "1::1", "4000::1", "8000::1", "c000::1", "e000::1", "fe80::1", "ff02::1", "fc00::1", "::2", "::a00:1", "2002:a00:1::1", "2002:c0a8:1::1", "2002:a9fe:a9fe::1", "2002:7f00:1::1", quad(192, 88, 99, 1)]) assert.equal(blockedAddress(ip), true, `${ip} must be blocked`);
  for (const ip of ["2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "2001:4860:4860::8888", "2001:200::1", "2400:cb00::1", "2002:808:808::1", "2620:119:35::35", "::ffff:8.8.8.8"]) assert.equal(blockedAddress(ip), false, `${ip} must be allowed`);
});

for (const ip of ["100::1", "64:ff9b::1", "3fff::1", "2001:20::1", "4000::1", "2002:a00:1::1", quad(192, 88, 99, 1)]) {
  test(`R3 (allow-list): a host that resolves to ${ip} is refused before any git call`, async () => {
    const calls = [];
    const s = setup(fixture(GOOD), { exec: async (c, a) => { calls.push(a); return { code: 0, stdout: "", stderr: "" }; }, testSeam: undefined, resolve: async () => [ip] });
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.error, "blocked-address");
    assert.equal(calls.length, 0);
  });
}

// ---- 3: the fence also covers filesystem awaits

const fsGate = (match) => { let armed = false; let hit = null; const g = gate(); const wrap = (k) => async (p, ...a) => { if (armed && !hit && match(k, String(p))) { hit = k; await g.p; } return fsp[k](p, ...a); }; return { fs: { ...fsp, readdir: wrap("readdir"), readFile: wrap("readFile"), mkdir: wrap("mkdir") }, arm: () => { armed = true; }, hit: () => hit, release: g.release }; };

test("R10/R6: a cache read released after the deadline on the same-commit path cannot clear the persisted timeout error", async () => {
  const fx = fixture(GOOD); const a = setup(fx);
  await a.f.refresh(plain(), { force: true });
  const fg = fsGate((k, p) => k === "readdir" && /\/files$/.test(p));
  let fire;
  const f = createFactoryFetch({ ...a.deps, fs: fg.fs, timer: () => ({ promise: new Promise((r) => { fire = r; }), cancel() {} }) });
  fg.arm();
  const p = f.refresh(plain(), { force: true });
  await until(() => fg.hit(), "the cache read is in flight");
  fire();
  const r = await p;
  assert.equal(r.error, "timeout");
  fg.release();
  await f.settled();
  const meta = JSON.parse(fs.readFileSync(path.join(a.cacheRoot, "github.com/acme/factory/main", sha256("factory").slice(0, 8), "meta.json"), "utf8"));
  assert.equal(meta.error, "timeout", "a timed-out run cleared the stale error");
});

test("R5/R6: a mkdir released after the deadline leaves no staging once the whole body has settled", async () => {
  const fx = fixture(GOOD); const a = setup(fx);
  const fg = fsGate((k, p) => k === "mkdir" && /\.stage-/.test(p));
  let fire;
  const f = createFactoryFetch({ ...a.deps, fs: fg.fs, timer: () => ({ promise: new Promise((r) => { fire = r; }), cancel() {} }) });
  fg.arm();
  const p = f.refresh(plain(), { force: true });
  await until(() => fg.hit(), "the staging mkdir is in flight");
  fire();
  assert.equal((await p).error, "timeout");
  fg.release();
  await f.settled();
  assert.deepEqual(fs.readdirSync(a.cacheRoot).filter((x) => x.startsWith(".stage")), [], "the staging directory survived the deadline");
  assert.equal(a.calls.filter((c) => c.args.includes("fetch")).length, 0, "git fetch ran after the deadline");
});

// ---- 4: a unique match needs every other reading conclusively ruled out

test("ambiguous: one reading exists but another probe failed (not a clean not-found): unresolved, nothing picked or fetched", async () => {
  const calls = [];
  const exec = async (c, a) => {
    calls.push(a.join(" "));
    const ref = a[a.length - 1];
    if (a.includes("ls-remote")) return ref === "refs/heads/main" ? { code: 0, stdout: `${"f".repeat(40)}\t${ref}\n`, stderr: "" } : { code: 128, stdout: "", stderr: authFailure };
    return { code: 0, stdout: "", stderr: "" };
  };
  const s = setup(fixture(GOOD), { exec, helpersFor: async () => [] });
  const r = await s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  assert.equal(r.ok, false);
  assert.equal(r.code, "unresolved");
  assert.equal(r.state, "unavailable");
  assert.equal(r.files, undefined);
  assert.ok(r.candidates.length >= 1);
  assert.deepEqual(calls.filter((j) => /\b(fetch|ls-tree|cat-file|init)\b/.test(j.replace(/-c \S+/g, ""))).length, 0);
});

test("ambiguous: a probe that failed with a transient error among the others is also unresolved", async () => {
  const exec = async (c, a) => { const ref = a[a.length - 1]; if (a.includes("ls-remote")) return ref === "refs/heads/main" ? { code: 0, stdout: `${"f".repeat(40)}\t${ref}\n`, stderr: "" } : { code: 128, stdout: "", stderr: "error: RPC failed; HTTP 429" }; return { code: 0, stdout: "", stderr: "" }; };
  const s = setup(fixture(GOOD), { exec });
  const r = await s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  assert.equal(r.code, "unresolved");
  assert.equal(r.error, "ratelimit");
});

// ---- 5: the ordered helper chain

test("R12: helperChain keeps the order, honours empty resets, and matches by scheme, host, port and path prefix like git", () => {
  const u = "https://github.com/acme/factory";
  const L = (...x) => x;
  assert.deepEqual(helperChain(L("credential.helper cache", "credential.https://github.com.helper osxkeychain"), u), ["cache", "osxkeychain"]);
  assert.deepEqual(helperChain(L("credential.helper cache", "credential.https://github.com.helper ", "credential.https://github.com.helper store"), u), ["store"], "an empty value resets the list");
  assert.deepEqual(helperChain(L("credential.helper ", "credential.helper a", "credential.helper b"), u), ["a", "b"]);
  assert.deepEqual(helperChain(L("credential.https://gitlab.com.helper x", "credential.http://github.com.helper y", "credential.https://github.com:8443.helper z", "credential.https://evilgithub.com.helper w"), u), []);
  assert.deepEqual(helperChain(L("credential.https://github.com/acme.helper org", "credential.https://github.com/acm.helper no", "credential.https://github.com/other.helper no2"), u), ["org"]);
  assert.deepEqual(helperChain(L("credential.https://github.com/acme/factory.helper exact"), u), ["exact"]);
  assert.deepEqual(helperChain(L("credential.https://user@github.com.helper u"), u), [], "a pattern with a user needs a url with that user");
  assert.deepEqual(helperChain(L("credential.helper !gh auth git-credential", "credential.useHttpPath true", "credential.https://github.com.username bob"), u), ["!gh auth git-credential"], "only helper entries");
  assert.deepEqual(helperChain([], u), []);
  assert.deepEqual(helperChain(L("garbage", "credential.helper"), u), []);
});

test("auth (behavioural): a real two-helper chain (the first supplies the user name, the second the password) fetches; the last helper alone could not", async () => {
  const h = helperSetup(SECRET, { chain: true });
  assert.equal(h.helpersFor("https://github.com/acme/factory").length, 2);
  await withServer(SECRET, async (fx, srv) => {
    const s = setup(fx, httpSetup(srv, { helpersFor: h.helpersFor, helpers: undefined }));
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "fresh", JSON.stringify({ e: r.error, m: r.message }));
    assert.ok(h.calls().includes("user:get") && h.calls().includes("pass:get"), "both helpers were asked");
    assert.ok(!JSON.stringify(s.calls).includes(SECRET));
  });
  const only = helperSetup(SECRET, { chain: true });
  await withServer(SECRET, async (fx, srv) => {
    const last = only.helpersFor("https://github.com/acme/factory").slice(-1);
    const s = setup(fx, httpSetup(srv, { helpersFor: async () => last, helpers: undefined }));
    assert.equal((await s.f.refresh(plain(), { force: true })).state, "unavailable", "the control: the last helper alone must fail, so the chain is what makes this work");
  });
});

// ---- 2: the real bound of git's pack acquisition (documented residual): ulimit -f per file, one pack per fetch, the 30 s deadline

test("R6: the fetch call itself runs under the file-size ulimit with one pack kept (no loose-object explosion)", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(plain(), { force: true });
  const fe = s.calls.filter((c) => c.args.includes("fetch"));
  assert.ok(fe.length >= 1);
  for (const c of fe) { assert.match(c.args.join(" "), /ulimit -f "\$1"/); assert.ok(c.args.includes("16384")); assert.ok(c.args.includes("transfer.unpackLimit=1") && c.args.includes("fetch.unpackLimit=1")); }
});

test("R6: a compressible blob over 8 MiB at a schema path is refused and leaves no staging", async () => {
  const fx = fixture({ ...GOOD, "agents/bomb.md": "0".repeat(9 * 1024 * 1024) }); const s = setup(fx);
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "limit");
  noStaging(s.cacheRoot);
});

test("R6: an incompressible blob whose pack is over the file-size ulimit is refused by the ulimit and leaves no staging", async () => {
  const noise = execFileSync("sh", ["-c", "head -c 20971520 /dev/urandom | base64 | head -c 20971520"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const fx = fixture({ ...GOOD, "agents/noise.md": noise }); const s = setup(fx);
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.ok(["limit", "failed", "invalid"].includes(r.error), r.error);
  assert.equal(r.files, undefined);
  noStaging(s.cacheRoot);
});


// ======================= review 3 (T-MXTQGY6NQ7X)

const timerSeam = () => { const rec = { calls: [], fire: null }; return { rec, timer: (ms) => { rec.calls.push(ms); return { promise: new Promise((r) => { rec.fire = r; }), cancel() {} }; } }; };

// ---- 2: one 30 s budget across resolution, fetch and the cache swap

test("budget: an ambiguous refresh arms ONE deadline of 30 s for resolution, fetch and swap together", async () => {
  const fx = fixture(GOOD); const t = timerSeam();
  const s = setup(fx, { timer: t.timer });
  const r = await s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  assert.equal(r.state, "fresh");
  assert.deepEqual(t.rec.calls, [30000], "more than one deadline was started for one refresh");
});

test("budget: the deadline firing in the FETCH phase (after the candidates were resolved) ends the refresh; nothing runs after it is released", async () => {
  const g = gate(); const calls = []; const t = timerSeam();
  const exec = async (c, a) => {
    calls.push(a.join(" "));
    if (a.includes("ls-remote")) { const ref = a[a.length - 1]; return ref === "refs/heads/main" ? { code: 0, stdout: `${"1".repeat(40)}\t${ref}\n`, stderr: "" } : { code: 0, stdout: "", stderr: "" }; }
    if (a.includes("fetch")) { await g.p; return { code: 0, stdout: "", stderr: "" }; }
    return { code: 0, stdout: "", stderr: "" };
  };
  const s = setup(fixture(GOOD), { exec, timer: t.timer });
  const p = s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  await until(() => calls.some((j) => /\bfetch\b/.test(j.replace(/-c \S+/g, ""))), "the fetch phase started");
  const lsBefore = calls.filter((j) => j.includes("ls-remote")).length;
  t.rec.fire();
  assert.equal((await p).error, "timeout");
  const before = calls.length;
  g.release();
  await s.f.settled();
  assert.equal(calls.length, before, "git ran after the one deadline");
  assert.ok(lsBefore >= 2, "resolution probed both readings first");
  assert.deepEqual(t.rec.calls, [30000]);
});

test("budget: the deadline firing during candidate resolution leaves no time for a fetch", async () => {
  const g = gate(); const calls = []; const t = timerSeam();
  const exec = async (c, a) => { calls.push(a.join(" ")); if (a.includes("ls-remote")) { await g.p; return { code: 0, stdout: `${"2".repeat(40)}\trefs/heads/main\n`, stderr: "" }; } return { code: 0, stdout: "", stderr: "" }; };
  const s = setup(fixture(GOOD), { exec, timer: t.timer });
  const p = s.f.refresh(parseUrl("https://github.com/acme/factory/tree/main/factory"), { force: true });
  await until(() => calls.length >= 1, "a probe is in flight");
  t.rec.fire();
  assert.equal((await p).error, "timeout");
  g.release();
  await s.f.settled();
  assert.deepEqual(calls.filter((j) => /\b(fetch|ls-tree|cat-file|init)\b/.test(j.replace(/-c \S+/g, ""))), []);
});

test("budget: a restart of the deadline is impossible: two phases, one timer call, and the second phase starts already dead when the first ate the budget", async () => {
  const calls = []; const t = timerSeam();
  let fired = false;
  const exec = async (c, a) => {
    calls.push(a.join(" "));
    if (a.includes("ls-remote")) { if (!fired) { fired = true; t.rec.fire(); } return { code: 0, stdout: `${"3".repeat(40)}\trefs/heads/main\n`, stderr: "" }; }
    return { code: 0, stdout: "", stderr: "" };
  };
  const s = setup(fixture(GOOD), { exec, timer: t.timer });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.error, "timeout");
  assert.deepEqual(calls.filter((j) => /\b(fetch|ls-tree|cat-file|init)\b/.test(j.replace(/-c \S+/g, ""))), []);
});

// ---- 3: include / includeIf in the person's git config

test("R12: helper discovery follows [include] path like git (the helper lives in an included file); without --includes it is invisible", async () => {
  const h = helperSetup(SECRET, { included: true });
  assert.deepEqual(h.withoutIncludes(), [], "control: a lookup without --includes must miss the helper, so the include is what finds it");
  assert.equal(h.helpersFor("https://github.com/acme/factory").length, 1);
  await withServer(SECRET, async (fx, srv) => {
    const s = setup(fx, httpSetup(srv, { helpersFor: h.helpersFor, helpers: undefined }));
    const r = await s.f.refresh(plain(), { force: true });
    assert.equal(r.state, "fresh", JSON.stringify({ e: r.error, m: r.message }));
    assert.ok(h.calls().includes("pass:get"));
    assert.ok(!JSON.stringify(s.calls).includes(SECRET));
  });
});

// ---- 4: default ports

test("R12: helperChain treats an explicit default port like an omitted one (https 443, http 80) and still refuses other ports", () => {
  const u = "https://github.com/acme/factory";
  assert.deepEqual(helperChain(["credential.https://github.com:443.helper a"], u), ["a"]);
  assert.deepEqual(helperChain(["credential.https://github.com:8443.helper b"], u), []);
  assert.deepEqual(helperChain(["credential.https://github.com.helper c"], "https://github.com:443/acme/factory"), ["c"]);
  assert.deepEqual(helperChain(["credential.http://github.com:80.helper d"], "http://github.com/acme/factory"), ["d"]);
  assert.deepEqual(helperChain(["credential.https://github.com:80.helper e"], u), []);
});

// ---- 1 (b-lite): CPU and address-space limits on every call, an aggregate staging cap

const limitProbeGit = (dir, outFile) => { const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(); fs.writeFileSync(path.join(dir, "git"), `#!/bin/sh
case " $* " in *" ls-remote "*) { echo "f=$(ulimit -f)"; echo "t=$(ulimit -t)"; echo "v=$(ulimit -v 2>/dev/null)"; } >> ${outFile};; esac
exec ${real} "$@"
`, { mode: 0o755 }); return `${dir}:${path.dirname(real)}:/usr/bin:/bin`; };

test("R6: every git call runs with a CPU-time limit and an address-space limit (the wrapper passes them as argv)", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(plain(), { force: true });
  for (const c of s.calls) { const j = c.args.join(" "); assert.match(j, /ulimit -t "\$2"/); assert.match(j, /ulimit -v "\$3"/); assert.ok(c.args.includes("60"), "cpu seconds"); assert.ok(c.args.includes("2097152"), "address space (KiB)"); }
});

test("R6: the limits really reach git: the file-size and CPU limits are applied in the process (address space where the OS honours it)", async () => {
  const fx = fixture(GOOD); const dir = tmp(); const out = path.join(dir, "limits");
  const s = setup(fx, { path: limitProbeGit(dir, out), limits: { cpuSeconds: 77, vmKb: 3145728 } });
  await s.f.refresh(plain(), { force: true });
  const seen = Object.fromEntries(fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => l.split("=")));
  assert.equal(seen.t, "77");
  assert.notEqual(seen.f, "unlimited", "no file-size limit reached git");
  if (process.platform === "linux") assert.equal(seen.v, "3145728");
  else assert.ok(seen.v === "3145728" || seen.v === "unlimited", `address space is ${seen.v}: a platform that refuses ulimit -v falls back to the other limits, and git still ran`);
});

test("R6: a git that spins the CPU is killed by the CPU limit (no deadline needed), the refresh fails and leaves no staging", async () => {
  const fx = fixture(GOOD); const dir = tmp();
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const pidFile = path.join(dir, "pid");
  // The fake git spins only for cat-file, so the refresh reaches that phase through real ls-remote, fetch and ls-tree first.
  fs.writeFileSync(path.join(dir, "git"), `#!/bin/sh\ncase " $* " in *" cat-file "*) echo $$ > ${pidFile}; while :; do :; done;; esac\nexec ${real} "$@"\n`, { mode: 0o755 });
  const s = setup(fx, { path: `${dir}:${path.dirname(real)}:/usr/bin:/bin`, limits: { cpuSeconds: 2 } });
  const r = await s.f.refresh(plain(), { force: true });
  assert.ok(fs.existsSync(pidFile), `the refresh never reached the spin phase: it ended earlier with ${r.error} (${r.message})`);
  assert.equal(r.state, "unavailable");
  assert.ok(["failed", "invalid", "limit"].includes(r.error), r.error);
  const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, "the spinning child was killed by the CPU limit");
  noStaging(s.cacheRoot);
});

test("R6: the aggregate size of the staging repository is checked after the fetch and after each blob; over the cap it is refused and cleaned up", async () => {
  const fx = fixture(GOOD); const s = setup(fx, { limits: { stagingBytes: 2048 } });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "limit");
  noStaging(s.cacheRoot);
  assert.deepEqual(fs.readdirSync(s.cacheRoot).filter((x) => x.startsWith(".stage")), []);
});

test("R6: the staging repository entry count is capped too", async () => {
  const fx = fixture(GOOD); const s = setup(fx, { limits: { stagingEntries: 5 } });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.error, "limit");
  noStaging(s.cacheRoot);
});

test("R6: with the default caps a normal factory is still fetched (the aggregate check does not trip on git's own files)", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  assert.equal((await s.f.refresh(plain(), { force: true })).state, "fresh");
});


// ======================= review 4 (T-MXTQGY6NQ7X)

const countingGate = (match, nth) => { let n = 0; let hit = false; const g = gate(); return { wrap: (fn) => async (p, ...a) => { if (match(String(p)) && ++n === nth) { hit = true; await g.p; } return fn(p, ...a); }, hit: () => hit, release: g.release }; };
const stageSource = (log) => log.filter(([k, from]) => k === "rename" && /\.stage-/.test(String(from)));
const renameSpy = (base, log) => ({ ...base, rename: async (a, b) => { log.push(["rename", String(a), String(b)]); return base.rename(a, b); } });

test("admission: a deadline that fires while the swap waits for the cache lock starts no rename; the good copy is intact", async () => {
  const fx = fixture(GOOD); const a = setup(fx);
  const first = await a.f.refresh(plain(), { force: true });
  const c2 = fx.push({ "agents/a3.md": agentMd("a3") });
  // Run A holds the lock (its in-lock meta read is gated); run B queues behind it and its deadline fires.
  const gA = countingGate((p) => p.endsWith("meta.json"), 2);
  const A = createFactoryFetch({ ...a.deps, fs: { ...fsp, readFile: gA.wrap(fsp.readFile) } });
  const log = []; const gB = gate(); let wrote = false; let fire;
  const fsB = renameSpy({ ...fsp, writeFile: async (p, ...x) => { const r = await fsp.writeFile(p, ...x); if (/\.stage-.*\/meta\.json$/.test(String(p))) { wrote = true; } return r; } }, log);
  const B = createFactoryFetch({ ...a.deps, fs: fsB, timer: () => ({ promise: new Promise((r) => { fire = r; }), cancel() {} }) });
  const pA = A.refresh(plain(), { force: true });
  await until(() => gA.hit(), "run A is inside the lock");
  const pB = B.refresh(plain(), { force: true });
  await until(() => wrote, "run B staged its copy and queues for the lock");
  fire();
  assert.equal((await pB).error, "timeout");
  gA.release();
  await pA; await B.settled();
  assert.deepEqual(stageSource(log), [], "run B started a rename after its deadline");
  const meta = JSON.parse(fs.readFileSync(path.join(first.dir, "meta.json"), "utf8"));
  assert.equal(meta.commit, c2, "run A's admitted copy is what is on disk");
  assert.deepEqual(fs.readdirSync(a.cacheRoot).filter((x) => x.startsWith(".stage")), []);
  assert.deepEqual(listAll(a.cacheRoot).filter((x) => /\.old-/.test(x)), []);
});

test("admission: a deadline that fires while the in-lock meta read is pending starts no rename; the good copy stays and is marked stale", async () => {
  const fx = fixture(GOOD); const a = setup(fx);
  const first = await a.f.refresh(plain(), { force: true });
  fx.push({ "agents/a3.md": agentMd("a3") });
  const gB = countingGate((p) => p.endsWith("meta.json"), 2);
  const log = []; let fire;
  const B = createFactoryFetch({ ...a.deps, fs: renameSpy({ ...fsp, readFile: gB.wrap(fsp.readFile) }, log), timer: () => ({ promise: new Promise((r) => { fire = r; }), cancel() {} }) });
  const p = B.refresh(plain(), { force: true });
  await until(() => gB.hit(), "the in-lock meta read is pending");
  fire();
  assert.equal((await p).error, "timeout");
  gB.release();
  await B.settled();
  assert.deepEqual(stageSource(log), [], "a rename started after the deadline");
  const meta = JSON.parse(fs.readFileSync(path.join(first.dir, "meta.json"), "utf8"));
  assert.equal(meta.commit, first.commit, "the good copy was replaced");
  assert.equal(meta.error, "timeout");
  assert.deepEqual(Object.keys((await a.f.read(plain())).files).sort(), Object.keys(GOOD).sort());
  assert.deepEqual(fs.readdirSync(a.cacheRoot).filter((x) => x.startsWith(".stage")), []);
});

test("admission: a swap that was already started and then failed is rolled back: the old copy is back and no .old directory is left", async () => {
  const fx = fixture(GOOD); const a = setup(fx);
  const first = await a.f.refresh(plain(), { force: true });
  fx.push({ "agents/a3.md": agentMd("a3") });
  let renames = 0;
  const failing = { ...fsp, rename: async (x, y) => { if (/\.stage-/.test(String(x)) && !/meta\.json/.test(String(x))) { renames++; throw new Error("disk went away"); } return fsp.rename(x, y); } };
  const r = await createFactoryFetch({ ...a.deps, fs: failing }).refresh(plain(), { force: true });
  assert.equal(renames, 1);
  assert.equal(r.state, "stale");
  assert.equal(JSON.parse(fs.readFileSync(path.join(first.dir, "meta.json"), "utf8")).commit, first.commit);
  assert.deepEqual(listAll(a.cacheRoot).filter((x) => /\.old-|\.stage/.test(x)), []);
});

// ---- 2: the git staging node cap is not the schema file cap

const bigFactory = (agents, squads, extra = {}) => {
  const files = { "factory.md": FACTORY_MD, ...extra };
  for (let i = 0; i < agents; i++) files[`agents/a${i}.md`] = agentMd(`a${i}`);
  for (let i = 0; i < squads; i++) files[`squads/s${i}.md`] = squadMd(`s${i}`, "a0", ["a0"]);
  return files;
};

test("R6: a full schema tree at the cap (factory.md + 199 agents + 100 squads = 300 files, plus their two folders) is admitted", async () => {
  const fx = fixture(bigFactory(199, 100));
  const bad = [];
  const base = realExec([]);
  const s = setup(fx, { exec: async (c, a, o) => { const r = await base(c, a, o); if (r.code !== 0 || r.stderr.trim()) bad.push(`${a.filter((x) => /^(init|fetch|ls-tree|cat-file|ls-remote)$/.test(x))[0]} rc=${r.code} ${r.stderr.slice(0, 200)}`); return r; } });
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.state, "fresh", JSON.stringify({ e: r.error, m: r.message, bad: bad.slice(0, 3) }));
  assert.deepEqual(r.count, { agents: 199, squads: 100 });
  assert.equal(Object.keys(r.files).length, 300);
});

test("R6: 301 entries in the folder are refused even when only 300 are schema files", async () => {
  const fx = fixture(bigFactory(199, 100, { "extra.txt": "x" })); const s = setup(fx);
  const r = await s.f.refresh(plain(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "limit");
  noStaging(s.cacheRoot);
});

test("R4: git never runs a background repack or maintenance in the staging repository (it would rewrite files under the size check)", async () => {
  const fx = fixture(GOOD); const s = setup(fx);
  await s.f.refresh(plain(), { force: true });
  for (const c of s.calls) { assert.ok(c.args.includes("gc.auto=0") && c.args.includes("maintenance.auto=false"), c.args.join(" ").slice(0, 200)); }
});
