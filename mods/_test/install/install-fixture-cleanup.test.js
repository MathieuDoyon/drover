// The shared install fixture must not rely on node:test after(): an interrupted test-file process still has to remove only the temp dirs it tracked.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { until } from "../stubs/until.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(HERE, "install-fixture.js")).href;
const scratch = [];
after(() => { for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true }); });
const workspace = () => {
  const d = mkdtempSync(join(tmpdir(), "install-cleanup-test-"));
  scratch.push(d);
  return d;
};
const stranger = () => {
  const d = mkdtempSync(join(tmpdir(), "install-test-")); // same prefix, but not tracked by the child process
  scratch.push(d);
  return d;
};
const source = (mode) => `import { renameSync, writeFileSync } from "node:fs";
import { fixture, made } from ${JSON.stringify(FIXTURE)};
fixture();
writeFileSync(process.env.PROOF + ".tmp", JSON.stringify(made));
renameSync(process.env.PROOF + ".tmp", process.env.PROOF);
${mode === "exit" ? "process.exit(0);" : mode === "wait" ? "setInterval(() => {}, 1000);" : ""}
`;
function child(root, mode) {
  const script = join(root, `child-${mode}.mjs`);
  writeFileSync(script, source(mode));
  return { script, proof: join(root, "proof.json") };
}
function readTracked(proof) {
  const dirs = JSON.parse(readFileSync(proof, "utf8"));
  assert.ok(dirs.length >= 2, "the child did not track its fixture dirs");
  return dirs;
}
function assertOnlyTrackedGone(dirs, outside) {
  for (const d of dirs) assert.equal(existsSync(d), false, `tracked dir remains: ${d}`);
  assert.equal(existsSync(outside), true, "an unrelated install-test-* dir was removed");
}
const env = (proof) => { const e = { ...process.env, PROOF: proof }; delete e.NODE_TEST_CONTEXT; return e; };

test("install fixture cleanup: explicit process exit removes exactly the tracked dirs", () => {
  const root = workspace(), outside = stranger();
  const { script, proof } = child(root, "exit");
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: env(proof) });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assertOnlyTrackedGone(readTracked(proof), outside);
});

for (const sig of ["SIGTERM", "SIGINT"]) {
  test(`install fixture cleanup: ${sig} removes exactly the tracked dirs and still ends as ${sig}`, async () => {
    const root = workspace(), outside = stranger();
    const { script, proof } = child(root, "wait");
    const p = spawn(process.execPath, [script], { env: env(proof), stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (b) => { out += b; });
    p.stderr.on("data", (b) => { err += b; });
    const closed = new Promise((resolve) => p.once("close", (code, signal) => resolve({ code, signal })));
    const guard = setTimeout(() => { if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL"); }, 5000);
    guard.unref();
    try {
      await until(() => existsSync(proof), "the child wrote its tracked dirs");
      const dirs = readTracked(proof);
      p.kill(sig);
      const done = await closed;
      const code = sig === "SIGINT" ? 130 : 143;
      assert.ok(done.signal === sig || done.code === code, `child ended as ${done.signal || done.code}, not ${sig}/${code}: ${err}${out}`);
      assertOnlyTrackedGone(dirs, outside);
    } finally {
      clearTimeout(guard);
      if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL");
      await closed;
    }
  });
}

test("install fixture cleanup: node:test timeout cancellation removes exactly the tracked dirs", () => {
  const root = workspace(), outside = stranger();
  const proof = join(root, "proof.json");
  const hanging = join(root, "hanging.test.mjs");
  writeFileSync(hanging, `import { test } from "node:test";
import { renameSync, writeFileSync } from "node:fs";
import { noHasherPath, made } from ${JSON.stringify(FIXTURE)};
noHasherPath();
writeFileSync(process.env.PROOF + ".tmp", JSON.stringify(made));
renameSync(process.env.PROOF + ".tmp", process.env.PROOF);
test("hang", async () => { setInterval(() => {}, 1000); await new Promise(() => {}); });
`);
  const r = spawnSync(process.execPath, ["--test", "--test-timeout=1000", hanging], { encoding: "utf8", timeout: 10000, env: env(proof) });
  assert.notEqual(r.status, 0, "the hanging child test unexpectedly passed");
  assert.match(r.stdout + r.stderr, /test timed out|cancelled/);
  assertOnlyTrackedGone(readTracked(proof), outside);
});

test("install fixture cleanup: normal node:test completion still cleans the tracked dirs", () => {
  const root = workspace(), outside = stranger();
  const { script, proof } = child(root, "normal");
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: env(proof) });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assertOnlyTrackedGone(readTracked(proof), outside);
});
