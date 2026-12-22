import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tempdir } from "./tempdirs.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const HELPER = pathToFileURL(join(HERE, "tempdirs.js")).href;

test("tempdir cleanup: explicit process exit removes tracked dirs, including unwritable children", () => {
  const root = tempdir("tempdirs-test-");
  const iso = join(root, "iso");
  mkdirSync(iso);
  const script = join(root, "child.mjs");
  writeFileSync(script, `import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tempdir } from ${JSON.stringify(HELPER)};
const d = tempdir("child-");
mkdirSync(join(d, "locked"));
chmodSync(join(d, "locked"), 0o000);
process.exit(0);
`);
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, TMPDIR: iso } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(readdirSync(iso), []);
});

test("tempdir cleanup: a failing node:test process still removes tracked dirs", () => {
  const root = tempdir("tempdirs-test-");
  const iso = join(root, "iso");
  mkdirSync(iso);
  const script = join(root, "failing.test.mjs");
  writeFileSync(script, `import { test } from "node:test";
import { tempdir } from ${JSON.stringify(HELPER)};
tempdir("child-");
test("fails", () => { throw new Error("planned failure"); });
`);
  const env = { ...process.env, TMPDIR: iso };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ["--test", script], { encoding: "utf8", env });
  assert.notEqual(r.status, 0, "the failing child test unexpectedly passed");
  assert.deepEqual(readdirSync(iso), []);
});
