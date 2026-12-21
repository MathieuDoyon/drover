// T-MWO2HGQOEI2 (B5) doctor: links, _lib copies, souls. Shared fixture and helpers: doctor-fixture.js (split so node --test runs the parts in parallel: one file was ~160 s on a laptop, see T-MX0JIZHIUY6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BASH, DOCTOR_TOOLS, FAKE_SEC, GH, HASHERS, INSTALL_TOOLS, LINE, SK, SRC, binDir, buildFixture, copyFilter, doctor, fakeHerdr, fixture, fx, installIn, line, lines, made, makeFixture, sh, status, templates, tmp, which } from "./doctor-fixture.js";

test("a source mods/ holding .install.lock and .install-backups does not break the fixture's installer", () => {
  const src = tmp("doctor-src-");
  cpSync(SRC, src, { recursive: true, filter: copyFilter }); // seed without a real outer install's own lock
  mkdirSync(join(src, ".install.lock")); mkdirSync(join(src, ".install-backups", "run"), { recursive: true });
  const f = fx({ src });
  for (const n of [".install.lock", ".install-backups"]) assert.ok(!existsSync(join(f.repo, "mods", n)), n);
});

test("an installed fixture: 10 check lines in the shared grammar, a summary, exit 0, accept-locks ok, the hooks lines skipped (nothing installed)", () => {
  const f = fx();
  const r = doctor(f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ls = lines(r);
  assert.equal(ls.length, 11, r.stdout);
  for (const l of ls.slice(0, 10)) assert.match(l, LINE);
  assert.deepEqual(ls.slice(0, 10).map((l) => l.split("  ")[1]), ["mods-linked", "lib-copies", "souls", "lib-stamp", "cli-path", "accept-locks", "hooks-claude", "hooks-codex", "hooks-runtime", "hooks-locks"]);
  assert.match(ls[10], /^doctor: 5 ok, 0 warn, 0 fail$/);
  for (const c of ["hooks-claude", "hooks-codex", "hooks-runtime", "hooks-locks"]) assert.equal(status(r, c), "skip", line(r, c));
  for (const c of ["mods-linked", "lib-copies", "lib-stamp", "cli-path", "accept-locks"]) assert.equal(status(r, c), "ok", line(r, c));
  assert.equal(status(r, "souls"), "skip", line(r, "souls"));
});

test("the usage names doctor, and an unknown doctor argument exits 2", () => {
  const f = fx({ install: false });
  assert.match(doctor(f, { args: [] }).stderr, /drover doctor/);
  assert.equal(doctor(f, { args: ["doctor", "--nope"] }).status, 2);
});

test("--home <dir> checks that home instead of HERDR_APP_HOME", () => {
  const f = fx();
  const r = doctor(f, { args: ["doctor", "--home", f.home], env: { HERDR_APP_HOME: join(f.root, "elsewhere") } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("a mod with no link in the home: FAIL naming the mod, exit 1", () => {
  const f = fx();
  unlinkSync(join(f.home, "mods", "drover-tasks"));
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "mods-linked"), /^FAIL  mods-linked  .*drover-tasks.*missing/);
  assert.match(line(r, "mods-linked"), /install\.sh/);
});

test("a real folder instead of a link: FAIL 'not a link'", () => {
  const f = fx();
  rmSync(join(f.home, "mods", "drover-tasks"));
  cpSync(join(f.repo, "mods", "drover-tasks"), join(f.home, "mods", "drover-tasks"), { recursive: true });
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "mods-linked"), /^FAIL  mods-linked  .*drover-tasks.*not a link/);
});

test("a link to another path: FAIL 'points elsewhere', and no path, newline or secret text is printed", () => {
  const f = fx();
  rmSync(join(f.home, "mods", "drover-tasks"));
  const evil = `/nowhere/${"x".repeat(300)}\n${FAKE_SEC}=${SK}`;
  symlinkSync(evil, join(f.home, "mods", "drover-tasks"));
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "mods-linked"), /^FAIL  mods-linked  .*drover-tasks.*points elsewhere/);
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp(`nowhere|xxxx|${FAKE_SEC}|sk` + "-live"));
  for (const l of lines(r).slice(0, -1)) assert.match(l, LINE);
});

test("an edited _lib copy: FAIL lib-copies, a count and the install hint, never the content", () => {
  const f = fx();
  appendFileSync(join(f.repo, "mods", "drover-tasks", "store.js"), "\nconst TOKEN = '" + SK + "-FAKE';\n");
  appendFileSync(join(f.repo, "mods", "drover-board", "io.js"), "\n// edited\n");
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "lib-copies"), /^FAIL  lib-copies  .*differs: 2 files.*install\.sh/);
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp("sk" + "-live|FAKE"));
});

test("a missing _lib copy: FAIL lib-copies", () => {
  const f = fx();
  unlinkSync(join(f.repo, "mods", "drover-tasks", "store.js"));
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "lib-copies"), /^FAIL  lib-copies  .*(missing|differs)/);
});

test("drover-github/query.js present but the drover-config copy deleted: FAIL lib-copies", () => {
  const f = fx();
  unlinkSync(join(f.repo, "mods", "drover-config", "query.js"));
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "lib-copies"), /^FAIL  lib-copies  /);
});

test("the drover-config query.js copy edited: FAIL lib-copies", () => {
  const f = fx();
  appendFileSync(join(f.repo, "mods", "drover-config", "query.js"), "\n// edited\n");
  assert.equal(status(doctor(f), "lib-copies"), "FAIL");
});

test("a dropped mod leftover without main.js is not a mod link or copy target", () => {
  const f = fx();
  const leftover = join(f.repo, "mods", "drover-config");
  rmSync(leftover, { recursive: true, force: true });
  mkdirSync(leftover);
  writeFileSync(join(leftover, "gpui-kit.d.ts"), "// untracked\n");
  writeFileSync(join(leftover, "jsconfig.json"), "{}\n");
  unlinkSync(join(f.home, "mods", "drover-config"));
  const r = doctor(f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(status(r, "mods-linked"), "ok", line(r, "mods-linked"));
  assert.equal(status(r, "lib-copies"), "ok", line(r, "lib-copies"));
});

const runtimeSouls = (f, files = { "_herd.md": "herd", "wrangler.md": "soul" }) => {
  const dir = join(f.root, ".config", "drover-herdr", "souls");
  mkdirSync(dir, { recursive: true });
  for (const [n, text] of Object.entries(files)) writeFileSync(join(dir, n), text);
  return dir;
};

test("runtime souls present and readable: ok with their count", () => {
  const f = fx();
  runtimeSouls(f);
  const r = doctor(f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(line(r, "souls"), /^ok  souls  2 runtime souls present$/);
});

test("an empty runtime soul: FAIL souls", () => {
  const f = fx();
  runtimeSouls(f, { "_herd.md": "herd", "wrangler.md": "" });
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "souls"), /^FAIL  souls  .*wrangler\.md empty/);
});

test("_herd.md missing while another runtime soul exists: FAIL souls", () => {
  const f = fx();
  runtimeSouls(f, { "wrangler.md": "soul" });
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.match(line(r, "souls"), /^FAIL  souls  .*_herd\.md missing/);
});

// S1 (#145): a real file at <home>/layouts/drover.json (not the install.sh link) does not follow the repo's layout: it may lack the nav rail.
test("layout-nav: a real layouts/drover.json without the nav rail is a WARN that says what to do; exit stays 0", () => {
  const f = fx();
  const target = join(f.home, "layouts", "drover.json");
  unlinkSync(target);
  writeFileSync(target, JSON.stringify({ id: "root", children: [{ id: "tabs", content: { mod: "drover-tabs" } }] }));
  const r = doctor(f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(line(r, "layout-nav"), /^WARN  layout-nav  .*real file.*nav rail.*update.*relink/);
  assert.match(line(r, "layout-nav"), LINE);
  assert.match(lines(r).at(-1), /^doctor: 5 ok, 1 warn, 0 fail$/);
});

test("layout-nav: no line for the install.sh link, for a real file that already holds drover-nav, or when there is no layout file", () => {
  const f = fx();
  assert.equal(doctor(f).stdout.includes("layout-nav"), false, "the link");
  const target = join(f.home, "layouts", "drover.json");
  unlinkSync(target);
  assert.equal(doctor(f).stdout.includes("layout-nav"), false, "no layout file");
  writeFileSync(target, JSON.stringify({ id: "root", children: [{ id: "nav", content: { mod: "drover-nav" } }] }));
  assert.equal(doctor(f).stdout.includes("layout-nav"), false, "a real file with the nav");
});

test("layout-nav: the check is read-only: the real file is left as it was", () => {
  const f = fx();
  const target = join(f.home, "layouts", "drover.json");
  unlinkSync(target);
  writeFileSync(target, "{}");
  doctor(f);
  assert.equal(readFileSync(target, "utf8"), "{}");
  assert.equal(lstatSync(target).isSymbolicLink(), false);
});
