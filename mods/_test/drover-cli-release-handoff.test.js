// `drover release-handoff`: arguments are checked before anything is queued, the protocol is probed first (6 needed), then one op is sent.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, unlinkSync } from "node:fs";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "../drover-tasks/bin/drover");
const SHA = "a".repeat(40);
let home, inbox, timer, seen;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "crh-")); inbox = join(home, "data/drover-inbox"); mkdirSync(inbox, { recursive: true }); writeFileSync(join(home, "shared.json"), "{}"); seen = []; });
afterEach(() => { clearInterval(timer); rmSync(home, { recursive: true, force: true }); });
const cli = (args) => new Promise((resolve) => execFile("bash", [CLI, ...args], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home, DROVER_CONFIG_WAIT: "3", DROVER_WRITE_WAIT: "0" } }, (e, stdout, stderr) => resolve({ code: e ? e.code : 0, stdout, stderr })));
// A fake consumer: answers the probe with `protocol`, and the release op with `reply`. Records every op it saw.
const consumer = (protocol, reply) => {
  timer = setInterval(() => {
    for (const f of readdirSync(inbox).filter((n) => n.endsWith(".json"))) {
      const p = join(inbox, f), res = p.replace(/\.json$/, ".result");
      const cmd = JSON.parse(readFileSync(p, "utf8"));
      unlinkSync(p); // like the real consumer: a request is taken once
      seen.push(cmd);
      writeFileSync(res, cmd.op === "protocol" ? `ok: protocol ${protocol}` : reply);
    }
  }, 20);
};
const good = ["release-handoff", "T-ABC123", "--repo", "/r/app", "--pr", "12", "--sha", SHA, "--merged-at", "2026-12-11T10:00:00Z", "--state", "merged"];

test("bad or missing arguments: usage, exit 2, nothing queued", async () => {
  const swap = (flag, v) => { const a = [...good]; a[a.indexOf(flag) + 1] = v; return a; };
  const bad = [good.slice(0, 2), swap("--pr", "x"), swap("--sha", "zz"), swap("--repo", "rel/path"), swap("--state", "maybe"), ["release-handoff", "not-a-task", ...good.slice(2)], [...good, "--evil", "1"]];
  for (const a of bad) {
    const r = await cli(a);
    assert.equal(r.code, 2, `${a.join(" ")}: ${r.stderr}`);
  }
  assert.deepEqual(readdirSync(inbox), []);
});

test("an old consumer (protocol 5) is refused and the op is never sent", async () => {
  consumer(5, "ok: should not happen");
  const r = await cli(good);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /too old.*protocol 6 needed/);
  assert.deepEqual(seen.map((c) => c.op), ["protocol"]);
});

test("protocol 6: the op carries parent, repo, PR, SHA, time and state, and the answer is printed", async () => {
  consumer(6, "ok: T-NEW release started R-1");
  const r = await cli(good);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /ok: T-NEW release started R-1/);
  const op = seen.find((c) => c.op === "release-handoff");
  assert.deepEqual({ ...op, from: undefined, ttlMs: undefined }, { op: "release-handoff", parent: "T-ABC123", repo: "/r/app", pr: 12, sha: SHA, mergedAt: "2026-12-11T10:00:00Z", state: "merged", from: undefined, ttlMs: undefined });
});

test("a refusal from Drover is printed on stdout and exits 1", async () => {
  consumer(6, "error: PR is pending (not merged)");
  const r = await cli(good);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /pending/);
});

test("usage lists release-handoff and the release squad of projects", async () => {
  const r = await cli([]);
  assert.match(r.stdout + r.stderr, /drover release-handoff <T-/);
  assert.match(r.stdout + r.stderr, /drover projects .*release squad/);
});
