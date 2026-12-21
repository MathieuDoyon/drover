// doctor: read-only, no secrets, no Herdr, the shared output grammar. Shared fixture and helpers: doctor-fixture.js (split so node --test runs the parts in parallel: one file was ~160 s on a laptop, see T-MX0JIZHIUY6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BASH, DOCTOR_TOOLS, FAKE_SEC, GH, HASHERS, INSTALL_TOOLS, LINE, SK, SRC, binDir, buildFixture, copyFilter, doctor, fakeHerdr, fixture, fx, installIn, line, lines, made, makeFixture, sh, status, templates, tmp, which } from "./doctor-fixture.js";

function snapshot(dir, out = {}, rel = "") {
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n), st = lstatSync(p), k = `${rel}/${n}`;
    if (st.isSymbolicLink()) out[k] = `link ${readlinkSync(p)}`;
    else if (st.isDirectory()) { out[k] = `dir ${st.mtimeMs}`; snapshot(p, out, k); }
    else out[k] = `file ${st.mtimeMs} ${createHash("sha1").update(readFileSync(p)).digest("hex")}`;
  }
  return out;
}

test("read-only: the repo and the home are byte, name and mtime identical after a good and a failing run", () => {
  const f = fx();
  const before = snapshot(f.root);
  assert.equal(doctor(f).status, 0);
  appendFileSync(join(f.repo, "mods", "drover-tasks", "store.js"), "\n// x\n");
  unlinkSync(join(f.home, "mods", "drover-board"));
  const mid = snapshot(f.root);
  assert.equal(doctor(f).status, 1);
  assert.deepEqual(snapshot(f.root), mid);
  assert.notDeepEqual(mid, before); // the fixture did change between the runs, only doctor wrote nothing
});

test("no secrets: env values and file content never reach the output", () => {
  const f = fx();
  appendFileSync(join(f.repo, "mods", "drover-tasks", "store.js"), "\nconst k = '" + GH("FILE") + "';\n");
  writeFileSync(join(f.home, ".drover-lib-stamp"), GH("STAMP") + "\n");
  const r = doctor(f, { env: { TOKEN: GH("ENV1"), ["GITHUB" + "_TOKEN"]: GH("ENV2") } });
  assert.equal(status(r, "lib-copies"), "FAIL", r.stdout); // the run really looked at the secret-bearing file
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp("gh" + "p_|FAKE|XXXXXXXXXX"));
});

test("runs without Herdr: only HERDR_APP_HOME and a PATH with no herdr-app, hc or gh", () => {
  const f = fx();
  const r = doctor(f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, "");
});

test("every output line of every failing fixture above matches the grammar (a broken fixture with 3 failures at once)", () => {
  const f = fx();
  unlinkSync(join(f.home, "mods", "drover-tasks"));
  appendFileSync(join(f.repo, "mods", "drover-board", "io.js"), "\n// edited\n");
  const souls = join(f.root, ".config", "drover-herdr", "souls");
  mkdirSync(souls, { recursive: true });
  writeFileSync(join(souls, "_herd.md"), "herd"); writeFileSync(join(souls, "wrangler.md"), "");
  const r = doctor(f);
  assert.equal(r.status, 1);
  const ls = lines(r);
  for (const l of ls.slice(0, -1)) assert.match(l, LINE);
  assert.match(ls.at(-1), /^doctor: \d+ ok, \d+ warn, 3 fail$/);
});

// Inspector review findings 1-3
test("an unreadable _lib/copies.txt: FAIL with a fixed detail, exit 1, empty stderr, every line and the summary", { skip: process.getuid?.() === 0 && "root reads a chmod 000 file" }, () => {
  const f = fx();
  chmodSync(join(f.repo, "mods", "_lib", "copies.txt"), 0);
  const r = doctor(f);
  chmodSync(join(f.repo, "mods", "_lib", "copies.txt"), 0o644);
  assert.equal(r.status, 1, r.stdout);
  assert.equal(r.stderr, "", "a shell diagnostic leaked a path");
  assert.match(line(r, "lib-copies"), /^FAIL  lib-copies  _lib\/copies\.txt is missing or unreadable$/);
  assert.equal(lines(r).length, 11, r.stdout);
  assert.notEqual(status(r, "lib-stamp"), "ok"); // a manifest that cannot be read proves nothing
});

test("a shared file listed in copies.txt but missing in _lib: every line and the summary, lib-stamp skip, no early exit", () => {
  const f = fx();
  unlinkSync(join(f.repo, "mods", "_lib", "store.js"));
  const r = doctor(f);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, "");
  assert.equal(lines(r).length, 11, r.stdout);
  assert.equal(status(r, "lib-stamp"), "skip", line(r, "lib-stamp"));
  for (const c of ["cli-path", "hooks-claude", "hooks-codex", "hooks-locks"]) assert.notEqual(line(r, c).startsWith("(no "), true, c);
  assert.match(lines(r).at(-1), /^doctor: \d+ ok, \d+ warn, \d+ fail$/);
});

test("failure details are short and complete (count, first failure, the hint), never cut mid-phrase", () => {
  const f = fx();
  for (const m of ["drover-agents", "drover-board", "drover-config"]) unlinkSync(join(f.home, "mods", m));
  const missing = line(doctor(f), "mods-linked");
  assert.match(missing, /^FAIL  mods-linked  3 of \d+ mods: drover-agents missing \(\+2 more\); run install\.sh \(no DROVER_SKIP_MODS\)$/);
  const g = fx();
  rmSync(join(g.home, "mods", "drover-tasks")); symlinkSync("/nowhere", join(g.home, "mods", "drover-tasks"));
  assert.match(line(doctor(g), "mods-linked"), /^FAIL  mods-linked  1 of \d+ mods: drover-tasks points elsewhere; run install\.sh$/, "the skip-mod hint is for a missing mod only");
  const h = fx();
  for (const m of ["drover-tasks", "drover-board", "drover-config"]) appendFileSync(join(h.repo, "mods", m, "io.js"), "\n// x\n");
  assert.match(line(doctor(h), "lib-copies"), /^FAIL  lib-copies  differs: 3 files, first drover-[a-z]+\/io\.js; run install\.sh$/);
  const k = fx();
  const ksouls = join(k.root, ".config", "drover-herdr", "souls");
  mkdirSync(ksouls, { recursive: true });
  writeFileSync(join(ksouls, "_herd.md"), "herd");
  for (const n of ["wrangler.md", "scout.md", "qa.md"]) writeFileSync(join(ksouls, n), "");
  assert.match(line(doctor(k), "souls"), /^FAIL  souls  3 of \d+: [a-z-]+\.md empty \(\+2 more\)$/);
});
