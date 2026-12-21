// The factory tree is the one source of soul text. Tests parse it back instead of reading a bundled runtime copy.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseFactory } from "../_lib/factory.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const factoryDir = path.resolve(here, "../../factory");
const walk = (dir, base = dir, out = {}) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out[path.relative(base, p).split(path.sep).join("/")] = fs.readFileSync(p, "utf8");
  }
  return out;
};
const parsed = parseFactory(walk(factoryDir));
if (!parsed.ok) throw new Error(`factory/ does not parse: ${JSON.stringify(parsed.errors)}`);
export const factorySouls = Object.freeze(structuredClone(parsed.souls));
export const factorySoul = (name) => {
  const text = factorySouls[name];
  if (typeof text !== "string") throw new Error(`factory has no soul ${name}`);
  return text;
};
