// Headless `drover agents export`: reads <home>/shared.json and the soul files (read-only; a missing or malformed saved herd is an error) and runs the SAME core as the mods
// (../herd-export.js). It never opens an environment file (agents/*.json) and never writes. The shell script is only a transport.
// Usage: node drover-export.mjs --home <dir> [--agent <id>]... [--squad <id>]...
//        node drover-export.mjs --home <dir> --factory <dir> [--souls <dir>]   (F4: writes a factory folder, the only write of this script)
// Output (stdout): "ok: exported …" header lines, "---", then the file; or a line starting "error:" and exit 1.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync, rmdirSync, renameSync, lstatSync } from "node:fs";
import { dirname, resolve, basename } from "node:path";
import { homedir } from "node:os";

const fail = (msg, code = 1) => { process.stdout.write(`${msg}\n`); process.exit(code); };
const args = process.argv.slice(2);
let home = "", factory = "", soulsDir = "";
const agents = [], squads = [];
for (let i = 0; i < args.length;) {
  const k = args[i];
  const v = args[i + 1];
  i += 2;
  if (typeof v !== "string") fail("error: bad arguments");
  if (k === "--home") home = v; else if (k === "--agent") agents.push(v); else if (k === "--squad") squads.push(v);
  else if (k === "--factory") factory = v; else if (k === "--souls") soulsDir = v; else fail("error: bad arguments");
}
if (soulsDir && !factory) fail("error: --souls is only for --factory");
if (factory && (agents.length || squads.length)) fail("error: --factory exports the whole herd; drop --agent and --squad");
if (!home) fail("error: --home is required");

// The core is plain ESM with its small imports, none of them Herdr-only. A Node that cannot load it (too old to
// run a .js file as ESM) exits 3, and the shell falls back to an open Drover mod.
let HE;
try { HE = await import("../herd-export.js"); } catch { fail("error: this node cannot load the export core", 3); }

// No saved herd is never replaced by a built-in or source-tree substitute: the export is of the person's saved herd only.
let raw;
try { raw = JSON.parse(readFileSync(`${home}/shared.json`, "utf8"))["drover.agents"]; }
catch (e) { if (e?.code !== "ENOENT") fail("error: cannot read shared.json"); }
const valid = raw && typeof raw === "object" && !Array.isArray(raw) && Array.isArray(raw.agents) && Array.isArray(raw.squads);
if (!valid) fail(raw == null ? "error: no saved herd; create or import agents first" : "error: the saved herd is malformed; nothing was exported");
const cfg = raw;

const missing = (e) => e?.code === "ENOENT" || e?.code === "ENOTDIR";
const runtimeSoulsDir = () => `${homedir()}/.config/drover-herdr/souls`;
const legacySoulsDir = () => `${home}/mods/drover-agents/souls`;
function readSoulTexts(dir, required = false) {
  const out = {};
  let entries = [];
  try { entries = readdirSync(dir); }
  catch (e) { if (!required && missing(e)) return out; fail("error: cannot read the soul files"); }
  try { for (const f of entries) { const m = /^(_herd|[a-z0-9-]{1,64})\.md$/.exec(f); if (m) out[m[1]] = readFileSync(`${dir}/${f}`, "utf8"); } }
  catch { fail("error: cannot read the soul files"); }
  return out;
}
const soulNames = (dir) => {
  let entries = [];
  try { entries = readdirSync(dir); }
  catch (e) { if (missing(e)) return []; fail("error: cannot read the soul files"); }
  return entries.map((f) => /^(_herd|[a-z0-9-]{1,64})\.md$/.exec(f)?.[1]).filter(Boolean);
};
// The effective runtime souls, one name at a time: a readable data-dir copy wins; the legacy copy is read only when that name has none.
const effectiveSoulTexts = () => {
  const data = runtimeSoulsDir(), legacy = legacySoulsDir(), out = {};
  for (const name of new Set([...soulNames(legacy), ...soulNames(data)])) {
    let text = null;
    try { text = readFileSync(`${data}/${name}.md`, "utf8"); } catch {}
    if (text == null) {
      try { text = readFileSync(`${legacy}/${name}.md`, "utf8"); }
      catch (e) { if (!missing(e)) fail("error: cannot read the soul files"); }
    }
    if (text != null) out[name] = text;
  }
  return out;
};

if (factory) await writeFactory();

const soulTexts = effectiveSoulTexts();
const souls = {};
for (const [name, text] of Object.entries(soulTexts)) if (name !== "_herd") souls[name] = HE.soulHash(text, soulTexts._herd ?? "");

// home (the --home above is the app data folder) is the real user home: it becomes ~ in the export, like the Squads dialog and the mods.
const opts = { souls, app: "", now: Date.now(), home: homedir() };
if (agents.length) opts.agents = agents;
if (squads.length) opts.squads = squads;
const sum = HE.exportSummary(HE.exportHerd(cfg, opts));
if (sum.error) fail(sum.error);
process.stdout.write([...sum.header, "---", sum.file].join("\n") + "\n");

// --factory <dir>: the Markdown tree of scope 4.1 (_lib/factory-export.js). The folder must not exist, be empty, or hold a factory.md of an earlier run
// (then it is replaced whole, so a removed agent leaves no stale file). Anything else is refused and nothing is touched.
async function writeFactory() {
  let FX;
  try { FX = await import("../factory-export.js"); } catch { fail("error: this node cannot load the export core", 3); }
  const souls = soulsDir ? readSoulTexts(soulsDir, true) : effectiveSoulTexts();
  const r = FX.factoryTree(cfg, { souls, home: homedir(), name: "Drover starter herd", description: "A starter herd for Drover: its agents, squads and souls, imported only after review." });
  if (!r.ok) fail(["error: the factory export was refused:", ...r.errors.map((e) => `  ${e.path} · ${e.rule}`)].join("\n"));
  // The target is a new or empty real folder, or an exact earlier export: factory.md plus agents/ and squads/ holding only regular .md files, and nothing
  // else, all real (no link anywhere). Anything else is refused before a byte is touched. The new tree is written beside it and swapped in by rename,
  // so a failed write leaves the previous folder as it was.
  const parent = dirname(resolve(factory)), name = basename(resolve(factory));
  const lst = (p) => { try { return lstatSync(p); } catch { return null; } };
  const st = lst(factory);
  let replace = false;
  if (st) {
    if (!st.isDirectory()) fail("error: the factory target is not a real folder (a link or a file is never replaced); nothing was written");
    const entries = readdirSync(factory);
    if (entries.length) {
      // Positive identification: every file is a regular file under factory.md, agents/ or squads/, and the whole folder is a valid factory that
      // the importer parses with nothing left over. Prose, notes or a half-edited file make it "not ours" and nothing is touched.
      const files = {};
      let ours = entries.every((e) => ["factory.md", "agents", "squads"].includes(e)) && lst(`${factory}/factory.md`)?.isFile() === true;
      if (ours) {
        files["factory.md"] = readFileSync(`${factory}/factory.md`, "utf8");
        for (const d of ["agents", "squads"]) {
          if (!entries.includes(d)) continue;
          if (!lst(`${factory}/${d}`)?.isDirectory()) { ours = false; break; }
          for (const f of readdirSync(`${factory}/${d}`)) {
            if (!/\.md$/.test(f) || !lst(`${factory}/${d}/${f}`)?.isFile()) { ours = false; break; }
            files[`${d}/${f}`] = readFileSync(`${factory}/${d}/${f}`, "utf8");
          }
        }
      }
      if (ours) { let P; try { P = await import("../factory.js"); } catch { fail("error: this node cannot load the export core", 3); } const pr = P.parseFactory(files); ours = pr.ok && pr.ignored.length === 0; }
      if (!ours) fail("error: the factory target is not empty and is not a valid earlier factory export; nothing was written");
      replace = true;
    }
  }
  const stage = `${parent}/.${name}.new-${process.pid}`, backup = `${parent}/.${name}.old-${process.pid}`;
  // Before the swap a failure changes nothing. The swap is two renames; if the second fails the first is undone, and if that fails too the message says where the old folder is.
  try {
    mkdirSync(stage, { recursive: true });
    for (const [p, t] of Object.entries(r.files)) { mkdirSync(`${stage}/${p.split("/").slice(0, -1).join("/")}`, { recursive: true }); writeFileSync(`${stage}/${p}`, t); }
  } catch { rmSync(stage, { recursive: true, force: true }); fail("error: cannot write the factory folder; the previous folder is unchanged"); }
  try { if (st) { if (replace) renameSync(factory, backup); else rmdirSync(factory); } }
  catch { rmSync(stage, { recursive: true, force: true }); fail("error: cannot replace the factory folder; the previous folder is unchanged"); }
  try { renameSync(stage, factory); }
  catch {
    let undone = true;
    try { if (replace) renameSync(backup, factory); else mkdirSync(factory); } catch { undone = false; }
    rmSync(stage, { recursive: true, force: true });
    fail(undone ? "error: cannot put the new factory folder in place; the previous folder is unchanged" : `error: cannot put the new factory folder in place and could not restore the old one; it is at ${backup}`);
  }
  let left = "";
  if (replace) { try { rmSync(backup, { recursive: true }); } catch { left = ` (the old copy could not be removed: ${backup})`; } }
  const a = Object.keys(r.files).filter((p) => /^agents\/(?!_herd)/.test(p)).length, s = Object.keys(r.files).filter((p) => p.startsWith("squads/")).length;
  fail(`ok: wrote ${a} agents, ${s} squads to ${factory}${left}`, 0);
}
