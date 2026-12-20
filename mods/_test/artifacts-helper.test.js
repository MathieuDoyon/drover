// drover-artifacts: a read-only, symlink-safe lister and bounded reader for the Artifacts page. Temp dirs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readdirSync, realpathSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BIN = new URL("../drover-agents/bin/drover-artifacts", import.meta.url).pathname;
const root = () => realpathSync(mkdtempSync(join(tmpdir(), "artifacts-")));
const put = (p, text = "x") => { mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, text); };
const run = (...args) => { const p = spawnSync(BIN, args, { encoding: "utf8", env: { PATH: process.env.PATH } }); return { code: p.status, out: p.stdout, err: p.stderr, json: p.status === 0 ? JSON.parse(p.stdout) : null }; };
const tree = (dir) => readdirSync(dir, { recursive: true }).sort().join("|");

test("scan lists the .md files below the root with rel, size and mtime in ms; nothing else (a file directly in the root belongs to no project)", () => {
  const r = root();
  put(join(r, "P-1/ui/plan.md"), "hello");
  put(join(r, "P-1/notes.txt")); put(join(r, "_free/a.md"), "ab"); put(join(r, "top.md"), "x");
  utimesSync(join(r, "P-1/ui/plan.md"), 1700000000, 1700000000);
  const x = run("scan", "--root", r);
  assert.equal(x.code, 0, x.err);
  const byRel = Object.fromEntries(x.json.files.map((f) => [f.rel, f]));
  assert.deepEqual(Object.keys(byRel).sort(), ["P-1/ui/plan.md", "_free/a.md"]);
  assert.deepEqual([byRel["P-1/ui/plan.md"].size, byRel["P-1/ui/plan.md"].mtime], [5, 1700000000000]);
  assert.equal(x.json.truncated, false);
});

test("scan never follows a symlink (file, folder or loop), skips hidden folders, and never writes", () => {
  const r = root(), out = root();
  put(join(r, "P-1/real.md")); put(join(out, "secret.md"), "s"); put(join(out, "deep/secret2.md"), "s");
  symlinkSync(join(out, "secret.md"), join(r, "P-1/link.md"));
  symlinkSync(out, join(r, "P-1/linkdir"));
  symlinkSync(r, join(r, "P-1/loop"));
  put(join(r, "P-1/.git/x.md")); put(join(r, ".drover/y.md"));
  const before = tree(r);
  const x = run("scan", "--root", r);
  assert.deepEqual(x.json.files.map((f) => f.rel), ["P-1/real.md"]);
  assert.equal(tree(r), before);
});

test("scan caps the number of files and says so; a missing root lists nothing", () => {
  const r = root();
  for (let i = 0; i < 12; i++) put(join(r, `P/${i}.md`));
  const x = run("scan", "--root", r, "--max", "5");
  assert.equal(x.json.files.length, 5); assert.equal(x.json.truncated, true);
  assert.deepEqual(run("scan", "--root", join(r, "nope")).json, { files: [], truncated: false });
});

test("read returns the text, its size and truncated false; non-UTF-8 bytes become the replacement character", () => {
  const r = root();
  put(join(r, "P-1/a.md"), "# Hi é\n");
  writeFileSync(join(r, "P-1/bin.md"), Buffer.from([0x61, 0xff, 0x62]));
  assert.deepEqual(run("read", "--root", r, "P-1/a.md").json, { text: "# Hi é\n", truncated: false, size: 8 });
  assert.equal(run("read", "--root", r, "P-1/bin.md").json.text, "a�b");
});

test("read is bounded: at most --max bytes, truncated true past it, and a cut multibyte character is dropped", () => {
  const r = root();
  put(join(r, "P/big.md"), "é".repeat(100));
  const x = run("read", "--root", r, "P/big.md", "--max", "11");
  assert.equal(x.json.truncated, true); assert.equal(x.json.text, "é".repeat(5)); assert.equal(x.json.size, 200);
  assert.equal(run("read", "--root", r, "P/big.md", "--max", "200").json.truncated, false);
});

test("read refuses (null) a symlink at any component, a directory, a FIFO, a missing file and a non-.md name", () => {
  const r = root(), out = root();
  put(join(out, "secret.md"), "s"); put(join(r, "P/ok.md"), "ok");
  symlinkSync(join(out, "secret.md"), join(r, "P/link.md"));
  symlinkSync(out, join(r, "linkdir"));
  mkdirSync(join(r, "P/dir.md")); spawnSync("mkfifo", [join(r, "P/fifo.md")]);
  for (const rel of ["P/link.md", "linkdir/secret.md", "P/dir.md", "P/fifo.md", "P/missing.md", "P/ok.txt"]) assert.equal(run("read", "--root", r, rel).json, null, rel);
  assert.equal(run("read", "--root", r, "P/ok.md").json.text, "ok");
});

test("usage errors exit 1 with a message: no command, relative root, bad rel", () => {
  const r = root();
  for (const args of [[], ["scan"], ["scan", "--root", "rel"], ["read", "--root", r], ["read", "--root", r, "/abs.md"], ["read", "--root", r, "../x.md"], ["read", "--root", r, "a//b.md"], ["read", "--root", r, "./a.md"], ["nope", "--root", r]]) {
    const x = run(...args);
    assert.equal(x.code, 1, JSON.stringify(args)); assert.match(x.err, /^drover-artifacts: /);
  }
});
