// QA18 (T-MXTQH021C7Q): the real mod runtime's fs is a small sandboxed shim, not node fs/promises.
// This composes the factory fetch through that shape with real exec and a local git repo. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./hooks.js", import.meta.url);
const IO = await import("../_lib/io.js");
const { createFactoryFetch } = await import("../_lib/factory-fetch.js");
const { parseUrl } = await import("../_lib/factory.js");
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { execFile, execFileSync } from "node:child_process";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "fbridge-"));
const git = (cwd, args, env = {}) => execFileSync("git", args, { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", ...env } });
const realExec = (calls) => (cmd, args, opts = {}) => new Promise((resolve) => {
  calls?.push({ cmd, args, opts });
  execFile(cmd, args, { cwd: opts.cwd, timeout: opts.timeout ?? 30000, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (e, stdout, stderr) => resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") }));
});

const FACTORY_MD = "---\nschema_version: 1\nname: Runtime bridge factory\n---\n";
const agentMd = (id) => `---\nschema_version: 1\nid: ${id}\nname: ${id}\nrole: r\ncommand: echo hi\nversion: 1\n---\nBody for ${id}\n`;
const squadMd = (id) => `---\nschema_version: 1\nid: ${id}\nname: ${id}\nleader: a1\nversion: 1\nmembers:\n  - agent: a1\n    role: "r"\n---\n`;
const GOOD = { "factory.md": FACTORY_MD, "agents/a1.md": agentMd("a1"), "agents/a2.md": agentMd("a2"), "squads/s1.md": squadMd("s1") };

function fixture() {
  const root = tmp();
  const work = path.join(root, "work");
  fs.mkdirSync(work);
  git(work, ["init", "-q", "-b", "main"]);
  for (const [p, t] of Object.entries(GOOD)) { const f = path.join(work, "factory", p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
  git(work, ["add", "-A"]);
  git(work, ["commit", "-q", "-m", "c1"]);
  const bare = path.join(root, "bare.git");
  git(root, ["clone", "-q", "--bare", work, bare]);
  git(bare, ["config", "uploadpack.allowFilter", "true"]);
  git(bare, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
  return { root, bare, commit: git(bare, ["rev-parse", "main"]).trim() };
}

// A faithful double of the runtime shim established by the QA18 probes: exactly seven operations, writes only under appHome,
// reads only under the real home, Dirent has only name/isDirectory, and writeFile silently ignores options such as flag wx.
function runtimeShim({ appHome, realHome }) {
  const norm = (p) => path.resolve(String(p));
  const inside = (p, root) => { const q = norm(p), r = norm(root); return q === r || q.startsWith(`${r}${path.sep}`); };
  const writeRoot = (p) => { if (!inside(p, appHome)) throw new TypeError(`'${p}' is outside every granted write root`); };
  const readRoot = (p) => { if (!inside(p, realHome)) throw new TypeError(`'${p}' is outside every granted read root`); };
  return {
    readFile: async (p, ...a) => { readRoot(p); return fsp.readFile(p, ...a); },
    readdir: async (p, opts = {}) => {
      readRoot(p);
      const out = await fsp.readdir(p, opts);
      return opts?.withFileTypes ? out.map((e) => ({ name: e.name, isDirectory: () => e.isDirectory() })) : out;
    },
    exists: async (p) => { readRoot(p); return fs.existsSync(p); },
    writeFile: async (p, data, ..._ignored) => { writeRoot(p); return fsp.writeFile(p, data); },
    unlink: async (p) => { writeRoot(p); return fsp.unlink(p); },
    rmdir: async (p) => { writeRoot(p); return fsp.rmdir(p); },
    mkdir: async (p, opts) => { writeRoot(p); return fsp.mkdir(p, opts); },
  };
}

const homes = () => {
  const root = tmp();
  const appHome = path.join(root, "app-home");
  const realHome = path.join(root, "real-home");
  fs.mkdirSync(appHome, { recursive: true });
  fs.mkdirSync(realHome, { recursive: true });
  return { root, appHome, realHome, cacheRoot: path.join(realHome, ".config", "drover-herdr", "factory") };
};
const parsed = () => parseUrl("https://github.com/acme/factory/tree/main/factory");
const deps = ({ fx, shimFs, calls, cacheRoot, realHome, exec = realExec(calls), extra = {} }) => ({
  exec, fs: shimFs, cacheRoot, home: realHome, helpers: [], resolve: async () => ["140.82.112.3"], testSeam: { fileUrl: () => `file://${fx.bare}` }, ...extra,
});
const tree = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); out.push(p); if (e.isDirectory()) walk(p); } };
  if (fs.existsSync(dir)) walk(dir);
  return out;
};

test("the runtime-shim double is faithful: seven ops, roots, thin Dirent and ignored write options", async () => {
  const h = homes();
  const shim = runtimeShim(h);
  for (const k of ["rename", "rm", "lstat"]) assert.equal(shim[k], undefined, `${k} must not exist on the runtime shim`);
  await assert.rejects(shim.writeFile(path.join(h.realHome, "x"), "x"), /outside every granted write root/);
  await assert.rejects(shim.mkdir(path.join(h.realHome, "x")), /outside every granted write root/);
  await assert.rejects(shim.readFile("/etc/hosts", "utf8"), /outside every granted read root/);
  await assert.rejects(shim.exists(path.join(h.appHome, "x")), /outside every granted read root/);
  const inside = path.join(h.appHome, "ok");
  await shim.writeFile(inside, "one");
  await shim.writeFile(inside, "two", { flag: "wx" }); // the real shim ignores the option: this overwrite succeeds
  assert.equal(fs.readFileSync(inside, "utf8"), "two");
  fs.mkdirSync(path.join(h.realHome, "dir"));
  fs.writeFileSync(path.join(h.realHome, "dir", "f"), "x");
  const [ent] = await shim.readdir(path.join(h.realHome, "dir"), { withFileTypes: true });
  assert.equal(ent.name, "f");
  assert.equal(typeof ent.isDirectory, "function");
  assert.equal(ent.isFile, undefined, "the runtime Dirent has no isFile");
});

test("the old raw-shim composition reproduces QA18: error failed and no cache is created", async () => {
  const fx = fixture();
  const h = homes();
  const shim = runtimeShim(h);
  const f = createFactoryFetch(deps({ fx, shimFs: shim, calls: [], cacheRoot: h.cacheRoot, realHome: h.realHome }));
  const r = await f.refresh(parsed(), { force: true });
  assert.equal(r.state, "unavailable");
  assert.equal(r.error, "failed");
  assert.equal(fs.existsSync(h.cacheRoot), false, "a cache directory was created");
});

test("the io.js runtime bridge reaches fresh through the shim sandbox, rereads without network and keeps offline stale", async () => {
  const fx = fixture();
  const h = homes();
  const shim = runtimeShim(h);
  // Before the fix io.js has no createRuntimeFs: the fallback deliberately composes the old raw shim, so this test fails with the production symptom.
  const makeRuntimeFs = IO.createRuntimeFs ?? (({ hostFs }) => hostFs);
  const calls = [];
  const exec = realExec(calls);
  const bridged = makeRuntimeFs({ hostFs: shim, run: exec, appRoot: h.appHome });
  const cacheRoot = h.cacheRoot;
  const make = (xexec = exec) => createFactoryFetch(deps({ fx, shimFs: bridged, calls, cacheRoot, realHome: h.realHome, exec: xexec }));
  const r = await make().refresh(parsed(), { force: true });
  assert.equal(r.state, "fresh", `${r.error}: ${r.message}`);
  assert.equal(r.commit, fx.commit);
  assert.deepEqual(r.count, { agents: 2, squads: 1 });
  assert.ok(r.dir.startsWith(`${cacheRoot}/`), "the spec'd real-home cache path changed");
  assert.equal(fs.readFileSync(path.join(r.dir, "files", "agents", "a1.md"), "utf8"), GOOD["agents/a1.md"]);

  const readCalls = [];
  const reread = await createFactoryFetch(deps({ fx, shimFs: bridged, calls: readCalls, cacheRoot, realHome: h.realHome, exec: realExec(readCalls) })).read(parsed());
  assert.equal(reread.state, "fresh");
  assert.equal(readCalls.filter((c) => c.cmd === "env").length, 0, "a cache read ran git");

  const offlineGit = (cmd, args, opts = {}) => cmd === "env"
    ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal: unable to access: Could not resolve host: github.com" })
    : exec(cmd, args, opts);
  const stale = await make(offlineGit).refresh(parsed(), { force: true });
  assert.equal(stale.state, "stale", `${stale.error}: ${stale.message}`);
  assert.equal(stale.error, "dns");
  assert.equal(stale.commit, fx.commit);
  assert.deepEqual(Object.keys(stale.files).sort(), Object.keys(GOOD).sort());

  assert.equal(calls.filter((c) => c.cmd === "stat").length, 0, "per-file stat execs are too slow for the staging measurement");
  const measured = calls.filter((c) => ["find", "du"].includes(c.cmd)).length;
  assert.ok(measured > 0 && measured <= 12, `staging measurement used ${measured} bounded execs for a small factory`);
  assert.ok(calls.some((c) => c.cmd === "du") && calls.some((c) => c.cmd === "find" && c.args.includes("ls")), "the git tree uses du+find and the schema tree is measured exactly");
});




test("the runtime bridge supplies the node-ish operations the core needs, backed by exec outside the shim write root", async () => {
  const h = homes();
  const shim = runtimeShim(h);
  const bridged = IO.createRuntimeFs({ hostFs: shim, run: realExec([]), appRoot: h.appHome });
  const dir = path.join(h.realHome, "ops");
  await bridged.mkdir(path.join(dir, "a", "b"), { recursive: true });
  assert.equal(fs.statSync(path.join(dir, "a", "b")).isDirectory(), true);
  await assert.rejects(bridged.mkdir(path.join(dir, "x", "y")), "non-recursive mkdir must not create a missing parent");

  const one = path.join(dir, "one");
  const two = path.join(dir, "two");
  await bridged.writeFile(one, "abcdef");
  assert.equal((await bridged.lstat(one)).size, 6);
  await bridged.rename(one, two);
  assert.equal(fs.existsSync(one), false);
  assert.equal(fs.readFileSync(two, "utf8"), "abcdef");
  await bridged.rm(two);
  assert.equal(fs.existsSync(two), false);
  await bridged.rm(two, { force: true });

  const src = path.join(dir, "src");
  const target = path.join(dir, "target");
  fs.mkdirSync(src); fs.mkdirSync(target);
  fs.writeFileSync(path.join(src, "x"), "x"); fs.writeFileSync(path.join(target, "y"), "y");
  await assert.rejects(bridged.rename(src, target));
  assert.equal(fs.existsSync(path.join(src, "x")), true);
  assert.equal(fs.existsSync(path.join(target, "y")), true);
  assert.equal(fs.existsSync(path.join(target, "src")), false, "mv must never nest the source inside an existing target directory");
});

test("the core staging caps still refuse an over-limit tree through the bridge measurement", async () => {
  for (const limits of [{ stagingEntries: 1 }, { stagingBytes: 1 }]) {
    const fx = fixture();
    const h = homes();
    const shim = runtimeShim(h);
    const bridged = IO.createRuntimeFs({ hostFs: shim, run: realExec([]), appRoot: h.appHome });
    const f = createFactoryFetch(deps({ fx, shimFs: bridged, calls: [], cacheRoot: h.cacheRoot, realHome: h.realHome, extra: { limits } }));
    const r = await f.refresh(parsed(), { force: true });
    assert.equal(r.state, "unavailable");
    assert.equal(r.error, "limit");
  }
});

test("the runtime bridge measures schema files exactly and staging trees conservatively in bounded execs", async () => {
  const h = homes();
  const shim = runtimeShim(h);
  const calls = [];
  const bridged = (IO.createRuntimeFs ?? (({ hostFs }) => hostFs))({ hostFs: shim, run: realExec(calls), appRoot: h.appHome });
  const dir = path.join(h.realHome, "tree");
  fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
  fs.writeFileSync(path.join(dir, "a.md"), "abc");
  fs.writeFileSync(path.join(dir, "sub", "b.md"), "defg");
  fs.symlinkSync(path.join(dir, "a.md"), path.join(dir, "link.md"));
  const exactBytes = ["a.md", "sub/b.md", "link.md"].map((x) => fs.lstatSync(path.join(dir, x)).size).reduce((a, b) => a + b, 0);

  const files = await bridged.measure(dir, { filesOnly: true });
  assert.deepEqual(files, { bytes: exactBytes, entries: 3 }, "a symlink or other non-directory escaped the exact schema measurement");
  const all = await bridged.measure(dir);
  assert.equal(all.entries, 4, "the staging measurement must count files, directories and symlinks, never the root");
  assert.ok(all.bytes >= exactBytes, `staging bytes ${all.bytes} under-counted the logical file bytes ${exactBytes}`);
  assert.deepEqual(await bridged.measure(path.join(h.realHome, "missing")), { bytes: 0, entries: 0 });
  assert.equal(calls.filter((c) => c.cmd === "stat").length, 0);
  assert.ok(calls.length <= 8, `measurement was not bounded: ${calls.length} execs`);
});

test("the runtime bridge reads a file past the shim byte cap with cat, without widening the read root", async () => {
  const h = homes();
  const shim = runtimeShim(h);
  const big = path.join(h.realHome, "big.txt");
  const text = "x".repeat(700000);
  fs.writeFileSync(big, text);
  const baseRead = shim.readFile;
  const capError = () => new Error("UTF-8: file is 700000 bytes, over the 512K-byte limit for fs.readFile; read it in pieces or keep it out of the script");
  shim.readFile = async (p, ...a) => { if (path.resolve(String(p)) === big) throw capError(); return baseRead(p, ...a); };
  const calls = [];
  const bridged = IO.createRuntimeFs({ hostFs: shim, run: realExec(calls), appRoot: h.appHome });

  assert.equal(await bridged.readFile(big, "utf8"), text);
  assert.equal(calls.filter((c) => c.cmd === "cat").length, 1);
  await assert.rejects(bridged.readFile(big), /byte limit for fs\.readFile/, "the binary form has no faithful string-exec fallback");
  await assert.rejects(bridged.readFile("/etc/hosts", "utf8"), /outside every granted read root/);
  await assert.rejects(bridged.readFile(path.join(h.realHome, "missing"), "utf8"), /ENOENT/);
  assert.equal(calls.filter((c) => c.cmd === "cat").length, 1, "a non-cap read failure fell back to cat");
});

test("the runtime bridge honors writeFile flag wx and never leaves its app-home content stage behind", async () => {
  const h = homes();
  const shim = runtimeShim(h);
  const makeRuntimeFs = IO.createRuntimeFs ?? (({ hostFs }) => hostFs);
  const bridged = makeRuntimeFs({ hostFs: shim, run: realExec([]), appRoot: h.appHome });
  const dst = path.join(h.realHome, "dst");
  fs.writeFileSync(dst, "old");
  await assert.rejects(bridged.writeFile(dst, "new", { flag: "wx" }), (e) => e?.code === "EEXIST");
  assert.equal(fs.readFileSync(dst, "utf8"), "old");
  assert.deepEqual(tree(path.join(h.appHome, "drover-factory-stage")), [], "the content stage was left behind");
});
