// Dropped-mod cleanup: a recorded or legacy home link whose mod folder is gone from the checkout is retired only under the link-record rules.
// Minimal fixture: two empty mods, no shared copies, a stub herdr-app. Everything is disposable.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../..");
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
const BIN = realpathSync(mkdtempSync(join(tmpdir(), "install-dropped-bin-")));
made.push(BIN);
writeFileSync(join(BIN, "herdr-app"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "install-dropped-")));
  made.push(root);
  const repo = join(root, "repo"), mods = join(repo, "mods"), home = join(root, "home");
  for (const d of [join(mods, "_lib"), join(mods, "drover-present"), join(mods, "drover-retired"), join(mods, "_layouts"), join(home, "mods"), join(home, "layouts")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(mods, "_lib", "copies.txt"), "");
  writeFileSync(join(mods, "drover-present", "main.js"), "present\n");
  writeFileSync(join(mods, "drover-retired", "main.js"), "retired\n");
  writeFileSync(join(mods, "_layouts", "drover.json"), "{}\n");
  copyFileSync(join(SRC, "install.sh"), join(mods, "install.sh"));
  const git = (...a) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: repo, encoding: "utf8" });
  assert.equal(git("init", "-q", "-b", "main").status, 0);
  assert.equal(git("add", "-A").status, 0);
  assert.equal(git("commit", "-q", "-m", "x").status, 0);
  return { root, repo, mods, home };
}

const run = (fx, shim = "") => spawnSync("bash", ["install.sh"], { cwd: fx.mods, encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: fx.home, PATH: `${shim ? `${shim}:` : ""}${BIN}:${process.env.PATH}` } });
const lpath = (fx, mod = "drover-retired") => join(fx.home, "mods", mod);
const lrec = (fx) => join(fx.home, ".drover-baseline", "links");
const recs = (fx) => readFileSync(lrec(fx), "utf8");
const recTarget = (fx, mod = "drover-retired") => (recs(fx).split("\n").find((l) => l.startsWith(`mods/${mod}\t`)) || "").split("\t")[1];
const lexists = (p) => Boolean(lstatSync(p, { throwIfNoEntry: false }));
const retireSource = (fx) => rmSync(join(fx.mods, "drover-retired"), { recursive: true, force: true });
function installed() {
  const fx = fixture();
  const first = run(fx);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(lexists(lpath(fx)), "the fixture did not make the link");
  assert.match(recs(fx), /^mods\/drover-retired\t/m, "the fixture did not record the link");
  retireSource(fx);
  return fx;
}

test("dropped mod: an exact recorded link is removed and its record forgotten", () => {
  const fx = installed();
  const r = run(fx);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(lexists(lpath(fx)), false, "the stale link remains");
  assert.doesNotMatch(recs(fx), /^mods\/drover-retired\t/m, "the stale record remains");
});

test("dropped mod: an exact link is not removed when its record cannot be forgotten first", () => {
  const fx = installed();
  const mv = spawnSync("sh", ["-c", "command -v mv"], { encoding: "utf8" }).stdout.trim();
  const shim = join(fx.root, "shim-mv"); mkdirSync(shim);
  writeFileSync(join(shim, "mv"), `#!/bin/bash\ncase "\${@: -1}" in */.drover-baseline/links) exit 1;; esac\nexec ${mv} "$@"\n`, { mode: 0o755 });
  const before = readlinkSync(lpath(fx)), recorded = recTarget(fx);
  const r = run(fx, shim);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /KEPT link .*its record cannot be put out of charge first/);
  assert.equal(readlinkSync(lpath(fx)), before, "the link was removed without its record first being forgotten");
  assert.equal(recTarget(fx), recorded, "the record was forgotten or rewritten despite the failed write");
});

test("dropped mod: an owner-repointed link is kept and reported", () => {
  const fx = installed();
  const recorded = recTarget(fx);
  const elsewhere = join(fx.root, "elsewhere");
  unlinkSync(lpath(fx)); symlinkSync(elsewhere, lpath(fx));
  const r = run(fx);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /KEPT link .*drover-retired.*owner-changed/);
  assert.equal(readlinkSync(lpath(fx)), elsewhere);
  assert.equal(recTarget(fx), recorded, "the record of a kept link was forgotten or rewritten");
});

test("dropped mod: an unknown-baseline legacy link is kept and reported", () => {
  const fx = installed();
  rmSync(lrec(fx)); // a legacy install predates the links record entirely
  const r = run(fx);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /KEPT link .*drover-retired.*unknown baseline/);
  assert.ok(lexists(lpath(fx)), "the unknown-baseline link was removed");
  assert.doesNotMatch(recs(fx), /^mods\/drover-retired\t/m, "the unknown-baseline link was put in charge");
});

test("dropped mod: an absent link only causes its stale record to be forgotten", () => {
  const fx = installed();
  unlinkSync(lpath(fx));
  const r = run(fx);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(recs(fx), /^mods\/drover-retired\t/m, "the now-useless record remains");
});

test("dropped mod: a real folder is untouched while its stale record is forgotten", () => {
  const fx = installed();
  unlinkSync(lpath(fx));
  mkdirSync(lpath(fx));
  writeFileSync(join(lpath(fx), "owner.txt"), "owner\n");
  const r = run(fx);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readFileSync(join(lpath(fx), "owner.txt"), "utf8"), "owner\n");
  assert.doesNotMatch(recs(fx), /^mods\/drover-retired\t/m, "the stale record remains");
});

test("dropped mod cleanup validates a record name before constructing its home path", () => {
  const fx = installed();
  unlinkSync(lpath(fx));
  const nested = join(fx.home, "mods", "evil", "nested");
  mkdirSync(join(fx.home, "mods", "evil"), { recursive: true });
  symlinkSync(fx.root, nested);
  writeFileSync(lrec(fx), `${recs(fx)}mods/drover-evil/nested\t${fx.root}\n`);
  const r = run(fx);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readlinkSync(nested), fx.root, "a path built from a malformed record name was removed");
});
