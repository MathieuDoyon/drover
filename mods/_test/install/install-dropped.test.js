// Dropped-mod cleanup: a recorded or legacy home link whose mod has no main.js in the checkout is retired only under the link-record rules.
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

test("dropped leftover without main.js: an unknown-baseline legacy link is kept and reported", () => {
  const fx = installed();
  const leftover = join(fx.mods, "drover-retired");
  mkdirSync(leftover);
  writeFileSync(join(leftover, "jsconfig.json"), "{}\n");
  rmSync(lrec(fx));
  const r = run(fx);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /KEPT link .*drover-retired.*unknown baseline/);
  assert.ok(lexists(lpath(fx)), "the unknown-baseline link was removed");
});

test("dropped leftover without main.js: an absent link only causes its stale record to be forgotten", () => {
  const fx = installed();
  const leftover = join(fx.mods, "drover-retired");
  mkdirSync(leftover);
  writeFileSync(join(leftover, "jsconfig.json"), "{}\n");
  unlinkSync(lpath(fx));
  const r = run(fx);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(lexists(lpath(fx)), false, "the leftover directory was linked as a live mod");
  assert.doesNotMatch(recs(fx), /^mods\/drover-retired\t/m, "the stale record remains");
});

test("dropped mod leftover without main.js is retired and receives no managed copies", () => {
  const fx = installed();
  const leftover = join(fx.mods, "drover-retired");
  writeFileSync(join(fx.mods, "_lib", "shared.js"), "shared\n");
  writeFileSync(join(fx.mods, "_lib", "copies.txt"), "shared.js\n");
  mkdirSync(leftover);
  writeFileSync(join(leftover, "gpui-kit.d.ts"), "// untracked\n");
  writeFileSync(join(leftover, "jsconfig.json"), "{}\n");
  for (const [source, file, target] of [["drover-github", "query.js", "drover-config"], ["drover-t3-menu", "space-switch.js", "drover-t3-tabs"]]) {
    mkdirSync(join(fx.mods, source));
    writeFileSync(join(fx.mods, source, "main.js"), "live\n");
    writeFileSync(join(fx.mods, source, file), "managed\n");
    mkdirSync(join(fx.mods, target));
    writeFileSync(join(fx.mods, target, "jsconfig.json"), "{}\n");
  }
  const shim = join(fx.root, "shim-check");
  const checkLog = join(fx.root, "checks.log");
  mkdirSync(shim);
  writeFileSync(join(shim, "herdr-app"), `#!/bin/sh\nprintf '%s\\n' "$2" >> ${JSON.stringify(checkLog)}\n[ "$1" = check ] || exit 1\n[ -f "$2/main.js" ]\n`, { mode: 0o755 });
  const r = run(fx, shim);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok   drover-present$/m, "the live mod was not checked");
  const checks = readFileSync(checkLog, "utf8").split("\n").filter(Boolean).map((p) => p.split("/").pop()).sort();
  assert.deepEqual(checks, ["drover-github", "drover-present", "drover-t3-menu"].sort(), "the checked mods are not exactly the live mods");
  assert.equal(lexists(lpath(fx)), false, "the stale link remains");
  assert.equal(lexists(join(leftover, "shared.js")), false, "a shared copy was written into the leftover directory");
  assert.equal(lexists(join(fx.mods, "drover-config", "query.js")), false, "a managed copy was written into the drover-config leftover directory");
  assert.equal(lexists(join(fx.mods, "drover-t3-tabs", "space-switch.js")), false, "a managed copy was written into the drover-t3-tabs leftover directory");
  assert.equal(lexists(join(leftover, "gpui-kit.d.ts")), true, "the untracked leftover file was removed");
  assert.equal(lexists(join(leftover, "jsconfig.json")), true, "the untracked leftover file was removed");
  assert.doesNotMatch(recs(fx), /^mods\/drover-retired\t/m, "the stale record remains");
});
