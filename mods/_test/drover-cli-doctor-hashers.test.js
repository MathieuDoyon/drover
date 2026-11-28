// doctor: the stamp hash equals the installer's with each hasher (3 real installs, kept apart for time). Shared fixture and helpers: doctor-fixture.js (split so node --test runs the parts in parallel: one file was ~160 s on a laptop, see T-MX0JIZHIUY6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BASH, DOCTOR_TOOLS, FAKE_SEC, GH, HASHERS, INSTALL_TOOLS, LINE, SK, SRC, binDir, buildFixture, copyFilter, doctor, fakeHerdr, fixture, fx, installIn, line, lines, made, makeFixture, sh, status, templates, tmp, which } from "./doctor-fixture.js";


test("the same hash as the real installer with each hasher (sha256sum, shasum, cksum): ok, then WARN after a change", () => {
  for (const h of HASHERS) {
    const f = fx({ hashers: [h] });
    assert.equal(status(doctor(f), "lib-stamp"), "ok", `${h}: ${line(doctor(f), "lib-stamp")}`);
    appendFileSync(join(f.repo, "mods", "_lib", "store.js"), "\n// changed\n");
    assert.equal(status(doctor(f), "lib-stamp"), "WARN", h);
  }
});
