// T-MWO2HGQOEI2 (B5): `drover doctor` is a read-only report: mods linked and equal to the repo, _lib copies equal, runtime souls when present,
// the _lib fingerprint vs the install.sh stamp, the CLI on PATH, the asks hooks of Claude and Codex (B4a, read-only). One line per check, exit 0 unless a check FAILs.
// Everything runs in a disposable repo copy and a disposable HERDR_APP_HOME, with a private PATH: no Herdr, hc or gh, never the real home.
// The stamp is written by the REAL install.sh (fake `herdr-app check`), so doctor and installer must agree on the hash byte for byte.
import { after } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
export const sh = (cwd, cmd, args, env = {}) => spawnSync(cmd, args, { cwd, encoding: "utf8", env });
export const which = (n) => { const r = spawnSync("sh", ["-c", `command -v ${n === "[" ? "'['" : n}`], { encoding: "utf8" }); const p = r.stdout.trim(); return r.status === 0 && p.startsWith("/") ? p : ""; };
export const BASH = which("bash");
export const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
export const tmp = (p) => { const d = realpathSync(mkdtempSync(join(tmpdir(), p))); made.push(d); return d; };

// Secret-shaped fakes are built by concatenation: the public leak scan flags the literal prefixes, and the file must not hold one.
export const SK = "sk" + "-live-0123456789";
export const GH = (tag) => "gh" + "p_" + tag + "X".repeat(36); // a 36+ char token after the prefix, like a real one
export const FAKE_SEC = "FAKE_SEC" + "RET";
export const DOCTOR_TOOLS = ["bash", "sh", "env", "cat", "cmp", "readlink", "dirname", "basename", "wc", "tr", "sed", "head", "tail", "grep", "ls", "cut", "expr", "test", "[", "date"];
export const INSTALL_TOOLS = [...DOCTOR_TOOLS, "git", "cp", "mv", "rm", "ln", "install", "mkdir", "awk", "sort", "touch", "chmod", "uname", "rmdir"];
export const HASHERS = ["sha256sum", "shasum", "cksum"].filter(which);
// A private bin dir with symlinks to only the named tools (hashers listed on purpose), plus optional extra entries { name: target }.
export function binDir(tools, hashers, extra = {}) {
  const dir = tmp("doctor-bin-");
  for (const n of [...tools, ...hashers]) { const p = which(n); if (p) symlinkSync(p, join(dir, n)); }
  for (const [n, target] of Object.entries(extra)) symlinkSync(target, join(dir, n));
  const names = readdirSync(dir);
  for (const bad of ["herdr-app", "hc", "gh", "herdr"]) assert.ok(!names.includes(bad), `${bad} is on the private PATH`);
  return dir;
}
export const fakeHerdr = () => { const d = tmp("doctor-fake-"); writeFileSync(join(d, "herdr-app"), "#!/bin/sh\nexit 0\n", { mode: 0o755 }); return d; };

// A real install runs this suite while holding mods/.install.lock (and may leave .install-backups): never copy them, or the fixture's own installer is refused.
export const copyFilter = (p) => !p.includes("node_modules") && !/\/\.install(\.lock|-backups)$/.test(p);
// a repo whose mods/ is a copy of this one, a Herdr home, and the real installer run once (links + stamp)
// install.sh is thousands of process spawns: ~10 s per fixture on a laptop, so 45 fixtures overran --test-timeout there (CI is faster). The default
// fixture (real src, installed) is therefore built once per hashers set and copied back to ONE fixed path per run (the links, stamp and baseline hold
// absolute paths, so a copy must land where the template was built). Tests are synchronous: a fixture is dead once the next one is made.
export const templates = new Map();
let live = "";
export function fixture(opts = {}) {
  const { install = true, hashers = HASHERS, src = SRC } = opts;
  if (!install || src !== SRC) return buildFixture(opts, tmp("doctor-test-"));
  live ||= tmp("doctor-live-");
  const root = join(live, "root");
  const key = hashers.join(",");
  rmSync(root, { recursive: true, force: true });
  if (!templates.has(key)) {
    const f = buildFixture(opts, root);
    const tpl = tmp("doctor-tpl-");
    cpSync(root, tpl, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
    templates.set(key, tpl);
    return f;
  }
  cpSync(templates.get(key), root, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
  return makeFixture(root, hashers);
}
export function buildFixture({ install = true, hashers = HASHERS, src = SRC } = {}, root) {
  mkdirSync(root, { recursive: true });
  const repo = join(root, "repo");
  mkdirSync(repo);
  cpSync(src, join(repo, "mods"), { recursive: true, filter: copyFilter });
  const g = (...a) => { const r = sh(repo, which("git"), ["-c", "user.email=t@t", "-c", "user.name=t", ...a], process.env); assert.equal(r.status, 0, r.stderr); };
  g("init", "-q", "-b", "main"); g("add", "-A"); g("commit", "-q", "-m", "x");
  const home = join(root, "home");
  mkdirSync(join(home, "mods"), { recursive: true }); mkdirSync(join(home, "layouts"));
  const f = makeFixture(root, hashers);
  if (install) f.install();
  return f;
}
export function makeFixture(root, hashers) {
  const repo = join(root, "repo"), home = join(root, "home"), cli = join(repo, "mods", "drover-tasks", "bin", "drover");
  const f = { root, repo, home, cli, hashers, dbin: binDir(DOCTOR_TOOLS, hashers, { drover: cli }), install: () => installIn(f) };
  return f;
}
// the installer needs its own tools and a fake herdr-app; doctor never gets them
export const installIn = (f) => {
  const path = `${fakeHerdr()}:${binDir(INSTALL_TOOLS, f.hashers)}`;
  const r = sh(join(f.repo, "mods"), BASH, ["install.sh"], { PATH: path, HOME: f.root, HERDR_APP_HOME: f.home });
  assert.equal(r.status, 0, r.stderr + r.stdout);
};
export const fx = fixture;
export const doctor = (f, { path, args = ["doctor"], env = {}, cli } = {}) => sh(f.root, BASH, [cli ?? f.cli, ...args], { PATH: path ?? f.dbin, HOME: f.root, HERDR_APP_HOME: f.home, ...env });
export const lines = (r) => r.stdout.trimEnd().split("\n");
export const line = (r, check) => lines(r).find((l) => new RegExp(`^(ok|FAIL|WARN|skip)  ${check}  `).test(l)) ?? `(no ${check} line)\n${r.stdout}${r.stderr}`;
export const status = (r, check) => line(r, check).split("  ")[0];
export const LINE = /^(ok|FAIL|WARN|skip)  [a-z-]+  .{0,100}$/;
