// `drover projects` shows a project's release squad id (and nothing extra for a project without one).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "../drover-tasks/bin/drover");

test("projects prints release_squad when set, and the old line when not", () => {
  const home = mkdtempSync(join(tmpdir(), "cproj-"));
  const p = (id, name, extra = {}) => ({ id, name, repos: [{ path: `/r/${name}`, default: true }], ...extra });
  writeFileSync(join(home, "shared.json"), JSON.stringify({ "drover.projects": [p("P-1", "plain"), p("P-2", "shipper", { release_squad: "ship-it" })] }));
  const out = execFileSync("bash", [CLI, "projects"], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home } });
  assert.match(out, /^P-1  plain  \/r\/plain$/m);
  assert.match(out, /^P-2  shipper  \/r\/shipper  release: ship-it$/m);
});
