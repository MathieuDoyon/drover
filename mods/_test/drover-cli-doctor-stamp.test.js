// doctor: the _lib stamp and the CLI on PATH. Shared fixture and helpers: doctor-fixture.js (split so node --test runs the parts in parallel: one file was ~160 s on a laptop, see T-MX0JIZHIUY6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BASH, DOCTOR_TOOLS, FAKE_SEC, GH, HASHERS, INSTALL_TOOLS, LINE, SK, SRC, binDir, buildFixture, copyFilter, doctor, fakeHerdr, fixture, fx, installIn, line, lines, made, makeFixture, sh, status, templates, tmp, which } from "./doctor-fixture.js";

test("a changed shared file after the install: WARN lib-stamp (reopen the window), exit 0 on that check alone", () => {
  const f = fx();
  appendFileSync(join(f.repo, "mods", "_lib", "store.js"), "\n// changed\n");
  const r = doctor(f);
  assert.equal(status(r, "lib-stamp"), "WARN", line(r, "lib-stamp"));
  assert.match(line(r, "lib-stamp"), /reopen the window/);
  assert.match(line(r, "lib-stamp"), /not probed/);
});

test("a stale stamp alone never fails the run (copies kept equal)", () => {
  const f = fx();
  const cur = join(f.repo, "mods");
  for (const m of readdirSync(cur).filter((n) => n.startsWith("drover-") || n === "_lib")) if (existsSync(join(cur, m, "store.js"))) appendFileSync(join(cur, m, "store.js"), "\n// pulled\n");
  const r = doctor(f);
  assert.equal(status(r, "lib-stamp"), "WARN");
  assert.equal(r.status, 0, r.stdout);
  assert.match(lines(r).at(-1), /^doctor: 5 ok, 1 warn, 0 fail$/);
});

test("links but no stamp (installed before the stamp existed): WARN lib-stamp", () => {
  const f = fx();
  unlinkSync(join(f.home, ".drover-lib-stamp"));
  assert.equal(status(doctor(f), "lib-stamp"), "WARN");
});

test("no stamp and no links: lib-stamp is skip, never a failure by itself", () => {
  const f = fx({ install: false });
  const r = doctor(f);
  assert.equal(status(r, "lib-stamp"), "skip", line(r, "lib-stamp"));
  assert.equal(status(r, "mods-linked"), "FAIL");
});

test("no hasher on PATH: lib-stamp is skip with a reason", () => {
  const f = fx();
  const r = doctor(f, { path: binDir(DOCTOR_TOOLS, []) });
  assert.equal(status(r, "lib-stamp"), "skip", line(r, "lib-stamp"));
});

test("a query.js-only change after the install: WARN lib-stamp", () => {
  const f = fx();
  appendFileSync(join(f.repo, "mods", "drover-github", "query.js"), "\n// changed\n");
  assert.equal(status(doctor(f), "lib-stamp"), "WARN");
});

test("CLI not on PATH: WARN cli-path, exit 0", () => {
  const f = fx();
  const r = doctor(f, { path: binDir(DOCTOR_TOOLS, HASHERS) });
  assert.equal(status(r, "cli-path"), "WARN", line(r, "cli-path"));
  assert.match(line(r, "cli-path"), /not on PATH/);
  assert.equal(r.status, 0, r.stdout);
});

test("a PATH copy that is another file: WARN 'PATH copy is another file', and the PATH dir text is never printed", () => {
  const f = fx();
  const evil = join(f.root, `p\n${FAKE_SEC}=${SK}`, "y".repeat(150), "y".repeat(150)); // a newline, a secret-looking name and 300+ chars of path
  mkdirSync(evil, { recursive: true });
  writeFileSync(join(evil, "drover"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const r = doctor(f, { path: `${evil}:${binDir(DOCTOR_TOOLS, HASHERS)}` });
  assert.equal(status(r, "cli-path"), "WARN", r.stdout + r.stderr);
  assert.match(line(r, "cli-path"), /PATH copy is another file/);
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp(`${FAKE_SEC}|sk` + "-live|yyyy"));
  for (const l of lines(r).slice(0, -1)) assert.match(l, LINE);
});

test("a PATH link to the script (the installed ~/.local/bin/drover) is the same file: ok cli-path", () => {
  const f = fx();
  assert.equal(status(doctor(f), "cli-path"), "ok");
});
