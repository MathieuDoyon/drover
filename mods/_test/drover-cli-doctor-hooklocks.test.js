// doctor: the hooks-locks check (T-MWO2HGDSXX1, B4a part A). Shared fixture and helpers: doctor-fixture.js (split so node --test runs the parts in parallel: one file was ~160 s on a laptop, see T-MX0JIZHIUY6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync, chmodSync, symlinkSync, mkdtempSync, mkdirSync, cpSync, readdirSync, lstatSync, readlinkSync, writeFileSync, appendFileSync, readFileSync, rmSync, existsSync, realpathSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BASH, DOCTOR_TOOLS, FAKE_SEC, GH, HASHERS, INSTALL_TOOLS, LINE, SK, SRC, binDir, buildFixture, copyFilter, doctor, fakeHerdr, fixture, fx, installIn, line, lines, made, makeFixture, sh, status, templates, tmp, which } from "./doctor-fixture.js";

const withNode = (f) => binDir(DOCTOR_TOOLS, f.hashers, { drover: f.cli, node: process.execPath });
const hookScript = (f) => join(f.repo, "mods", "drover-tasks", "bin", "drover-asks-hook");
const CLAUDE_SET = { PermissionRequest: "set", Notification: "set", PreToolUse: "set", PostToolUse: "clear", UserPromptSubmit: "clear", Stop: "clear", SessionEnd: "clear" };
const CODEX_SET = { PermissionRequest: "set", PostToolUse: "clear", UserPromptSubmit: "clear", Stop: "clear" };
const cfg = (script, events, extra = {}) => JSON.stringify({ theme: "dark", hooks: { Stop: [{ hooks: [{ type: "command", command: "/usr/local/bin/other-hook --flag" }] }], ...Object.fromEntries(Object.entries(events).map(([e, a]) => [e, [{ matcher: "", hooks: [{ type: "command", command: `${script} ${a}`, timeout: 5 }] }]])), ...extra } });
const put = (root, rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); return p; };
const hooksRun = (f, over = {}) => doctor(f, { path: withNode(f), env: { HOME: f.root, ...over } });
const bothLines = (r) => [line(r, "hooks-claude"), line(r, "hooks-codex")];

const lockDir = (f, name, ageMs) => { const p = join(f.home, "data", "drover-asks", name); mkdirSync(p, { recursive: true }); const t = (Date.now() - ageMs) / 1000; utimesSync(p, t, t); return p; };
// Under the full parallel suite a doctor process can start more than 8 s after the fixture is made. This node wrapper sets the young lock back to
// exactly 2 s old immediately before the real locks scan, keeping that case a positive-age check without depending on process startup time.
const nodeKeepingYoung = (f) => {
  const p = join(f.root, "node-keeping-young");
  writeFileSync(p, `#!/bin/sh
if [ "$2" = "locks" ] && [ -n "\${3:-}" ]; then
  "$DROVER_TEST_REAL_NODE" -e 'const fs=require("fs"),d=process.argv[1],t=new Date(Date.now()-2000);for(const n of fs.readdirSync(d))if(n.endsWith(".lock"))fs.utimesSync(d+"/"+n,t,t)' "$3" 2>/dev/null || true
fi
exec "$DROVER_TEST_REAL_NODE" "$@"
`, { mode: 0o755 });
  return binDir(DOCTOR_TOOLS, f.hashers, { drover: f.cli, node: p });
};
test("hooks-locks: no asks folder = skip; no lock or a young one = ok; a lock older than 10 s = WARN; fixed text, no path, never FAIL", () => {
  const f = fx();
  let r = hooksRun(f);
  assert.match(line(r, "hooks-locks"), /^skip  hooks-locks  no asks folder yet$/);
  mkdirSync(join(f.home, "data", "drover-asks"), { recursive: true });
  writeFileSync(join(f.home, "data", "drover-asks", "t1.json"), "{}");
  assert.match(line(hooksRun(f), "hooks-locks"), /^ok  hooks-locks  no stale lock$/);
  lockDir(f, "t1.lock", 2_000);
  assert.match(line(doctor(f, { path: nodeKeepingYoung(f), env: { HOME: f.root, DROVER_TEST_REAL_NODE: process.execPath } }), "hooks-locks"), /^ok  hooks-locks  no stale lock$/);
  lockDir(f, "t2.lock", 30_000);
  r = hooksRun(f);
  assert.match(line(r, "hooks-locks"), /^WARN  hooks-locks  a lock is older than 10 s \(a hook stopped mid-write; the next hook clears it\)$/);
  assert.equal(r.status, 0, "a WARN never fails doctor");
  const out = r.stdout + r.stderr;
  for (const s of [f.root, "t2.lock", "drover-asks"]) assert.ok(!out.includes(s), `printed ${s}`);
});
test("hooks-locks: a symlinked or plain-file lock name is ignored; no node = skip; the doctor creates nothing", () => {
  const f = fx();
  const d = join(f.home, "data", "drover-asks"); mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "t3.lock"), "not a dir"); const old = (Date.now() - 60_000) / 1000; utimesSync(join(d, "t3.lock"), old, old);
  symlinkSync(f.root, join(d, "t4.lock"));
  assert.match(line(hooksRun(f), "hooks-locks"), /^ok  hooks-locks  no stale lock$/);
  lockDir(f, "t5.lock", 60_000);
  assert.match(line(doctor(f, { env: { HOME: f.root } }), "hooks-locks"), /^skip  hooks-locks  cannot read the folder \(no node\)$/);
  assert.deepEqual(readdirSync(d).sort(), ["t3.lock", "t4.lock", "t5.lock"]);
});
