import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const mods = new URL("../", import.meta.url);

test("layout props are never read from init's _props argument", () => {
  const offenders = [];
  for (const dir of readdirSync(mods, { withFileTypes: true })) {
    if (!dir.isDirectory() || !dir.name.startsWith("drover-")) continue;
    const file = new URL(`${dir.name}/main.js`, mods);
    if (!existsSync(file)) continue;
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (line.includes("_props") && !/^\s*init\(\s*_props\b/.test(line)) offenders.push(`${dir.name}/main.js:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
