// doctor: accept locks (B3b). Shared fixture and helpers: doctor-fixture.js (split so node --test runs the parts in parallel: one file was ~160 s on a laptop, see T-MX0JIZHIUY6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BASH, DOCTOR_TOOLS, FAKE_SEC, GH, HASHERS, INSTALL_TOOLS, LINE, SK, SRC, binDir, buildFixture, copyFilter, doctor, fakeHerdr, fixture, fx, installIn, line, lines, made, makeFixture, sh, status, templates, tmp, which } from "./doctor-fixture.js";

// ---- accept locks (B3b): a read-only WARN for a lock older than 15 minutes; never a removal ----
const acceptLockDir = (f, name) => join(f.home, "data", "drover-accept", `${name}.lock`);
const mkLock = (f, name, content) => { mkdirSync(acceptLockDir(f, name), { recursive: true }); writeFileSync(join(acceptLockDir(f, name), "token"), content); };
const nowSec = () => Math.floor(Date.now() / 1000);

test("an accept lock older than 15 minutes: WARN with a count and where to read more; exit 0; the lock and its token are untouched", () => {
  const f = fx();
  mkLock(f, "P-1__T-1", `secret-looking-token\n${nowSec() - 16 * 60}`);
  const before = readFileSync(join(acceptLockDir(f, "P-1__T-1"), "token"), "utf8");
  const r = doctor(f);
  assert.equal(r.status, 0, "a WARN is not a failure");
  assert.equal(status(r, "accept-locks"), "WARN", line(r, "accept-locks"));
  assert.match(line(r, "accept-locks"), /1 accept lock.*older than 15 min/);
  assert.match(lines(r).at(-1), /^doctor: 5 ok, 1 warn, 0 fail$/);
  assert.ok(existsSync(acceptLockDir(f, "P-1__T-1")), "doctor removes nothing");
  assert.equal(readFileSync(join(acceptLockDir(f, "P-1__T-1"), "token"), "utf8"), before);
  assert.doesNotMatch(r.stdout + r.stderr, /secret-looking|P-1__T-1|drover-accept/, "no token, key or path is printed");
});

test("a fresh accept lock does not warn; two old ones are counted; an unreadable age counts as old", () => {
  const f = fx();
  mkLock(f, "P-1__T-1", `tk\n${nowSec() - 60}`);
  assert.equal(status(doctor(f), "accept-locks"), "ok");
  mkLock(f, "P-1__T-2", `tk\n${nowSec() - 3600}`);
  mkLock(f, "P-1__T-3", "no timestamp here");
  const r = doctor(f);
  assert.equal(status(r, "accept-locks"), "WARN");
  assert.match(line(r, "accept-locks"), /2 accept locks/);
  assert.ok(["P-1__T-1", "P-1__T-2", "P-1__T-3"].every((n) => existsSync(acceptLockDir(f, n))), "nothing removed");
});

test("an unreadable or empty token file is an old lock, never a crash or a removal", () => {
  const f = fx();
  mkdirSync(acceptLockDir(f, "P-1__T-9"), { recursive: true });
  const r = doctor(f);
  assert.equal(status(r, "accept-locks"), "WARN");
  assert.ok(existsSync(acceptLockDir(f, "P-1__T-9")));
});
