// Canonical copy lives in mods/_lib. Pure: turn a herd (agents, squads, soul texts) into the factory folder of scope 4.1 (Markdown with a strict YAML subset).
// No fs, no exec, no network. The text comes in, a map of path to text goes out. `drover agents export --factory` and the generator of factory/ both use it (F4).
// Safety: the secret scan of the JSON export runs on every field and every text; the exporter's home folder becomes ~; any other home path blocks.
// The result is parsed back with parseFactory before it is returned, so a tree that the importer would refuse is never written.
import { scanItems, scanSecrets, tildify, homePath, shown } from "./herd-export.js";
import { parseFactory, SCHEMA_VERSION } from "./factory.js";

const q = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`; // the only escapes the parser reads
const lf = (t) => String(t).replace(/\r\n/g, "\n");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The Squads screen role of an agent: the parenthesis of its soul's first line ("# Soul: Scout (leader of a Scouting Party)"), else its name.
function roleOf(agent, text) {
  const m = typeof text === "string" ? /^# .*?\(([^()\n]+)\)\s*$/.exec(text.split("\n", 1)[0]) : null;
  return cap(m ? m[1].trim() : agent.name);
}

// cfg: { agents: [{id, name, command, soul?, role?, version?}], squads: [{id, name, leader, members:[{agent, role}], version?, description?}] }
// opts: { souls: {name: text, _herd?: text}, name, description?, home? }
// Returns { ok: true, files: {path: text} } or { ok: false, errors: [{path, rule}] } (rule names only, never a value).
export function factoryTree(cfg, opts = {}) {
  const errors = [];
  const bad = (path, rule) => { if (errors.length < 50) errors.push({ path: shown(path), rule }); };
  if (!cfg || !Array.isArray(cfg.agents) || !Array.isArray(cfg.squads)) return { ok: false, errors: [{ path: "", rule: "input" }] };
  const home = opts.home;
  const souls = opts.souls && typeof opts.souls === "object" ? opts.souls : {};
  const text = (t) => tildify(lf(t), home);

  for (const h of scanItems(cfg)) bad(h.id, `secret:${h.field}:${h.rule}`);
  const files = {};
  const hasOwn = (id) => cfg.agents.some((a) => a.id === id && a.soul === id);

  for (const a of cfg.agents) {
    const path = `agents/${a.id}.md`;
    if (a.coordinator !== undefined && typeof a.coordinator !== "boolean") bad(path, "coordinator");
    const own = a.soul === a.id && typeof souls[a.id] === "string";
    if (a.soul && a.soul === a.id && !own) bad(path, "soul-missing");
    if (a.soul && a.soul !== a.id && !(hasOwn(a.soul) && typeof souls[a.soul] === "string")) bad(path, "soul-owner-agent-missing");
    const command = tildify(String(a.command ?? ""), home, true);
    const role = a.role ? String(a.role) : roleOf(a, souls[a.soul]);
    const fm = [
      "---", `schema_version: ${SCHEMA_VERSION}`, `id: ${q(a.id)}`, `name: ${q(a.name)}`, `role: ${q(role)}`, `command: ${q(command)}`, `version: ${Number.isInteger(a.version) ? a.version : 1}`,
      ...(a.soul && a.soul !== a.id ? [`soul: ${q(a.soul)}`] : []), ...(a.coordinator === true ? ["coordinator: true"] : []), "---",
    ].join("\n");
    files[path] = `${fm}\n${own ? text(souls[a.id]) : ""}`;
  }
  for (const s of cfg.squads) {
    const members = Array.isArray(s.members) ? s.members : [];
    const fm = [
      "---", `schema_version: ${SCHEMA_VERSION}`, `id: ${q(s.id)}`, `name: ${q(s.name)}`, `leader: ${q(s.leader)}`, `version: ${Number.isInteger(s.version) ? s.version : 1}`, "members:",
      ...members.flatMap((m) => [`  - agent: ${q(m.agent)}`, `    role: ${q(m.role ?? "")}`]), "---",
    ].join("\n");
    files[`squads/${s.id}.md`] = `${fm}\n${typeof s.description === "string" ? lf(s.description) : ""}`;
  }
  const name = String(opts.name ?? "");
  files["factory.md"] = ["---", `schema_version: ${SCHEMA_VERSION}`, `name: ${q(name)}`, ...(opts.description ? [`description: ${q(opts.description)}`] : []), "---", ""].join("\n");
  if (typeof souls._herd === "string") files["agents/_herd.md"] = text(souls._herd);

  for (const [p, t] of Object.entries(files)) {
    if (scanSecrets(t).length) bad(p, "secret");
    if (homePath(t)) bad(p, "home-path");
  }
  if (errors.length) return { ok: false, errors };
  const parsed = parseFactory(files);
  if (!parsed.ok) return { ok: false, errors: parsed.errors.map((e) => ({ path: e.path, rule: e.rule })) };
  return { ok: true, files, warnings: parsed.warnings };
}
