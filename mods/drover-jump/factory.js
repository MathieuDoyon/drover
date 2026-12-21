// Canonical copy lives in mods/_lib. Pure: parse a factory URL and a factory folder (Markdown with a strict YAML subset).
// No fs, no exec, no network, no node:crypto. The text of the files comes in; the plan data goes out.
// When parseUrl returns ambiguous=true, the top-level branch and folder are provisional display only (the first split):
// callers must resolve through the candidates (D9) and never use the top-level fields as the answer.
// Spec: scope 4.1 to 4.6 (schema, parser rules, URL parser), R2, R6, R7. Limits follow herd-export.js plus the fetch limits (D4).
import { utf8Bytes } from "./runs.js";
import { MAX_AGENTS, MAX_SQUADS, MAX_MEMBERS, shown } from "./herd-export.js";

export const SCHEMA_VERSION = 1;
export const LIMITS = {
  agents: MAX_AGENTS, squads: MAX_SQUADS, members: MAX_MEMBERS,
  entries: 300, fileBytes: 1048576, totalBytes: 2097152, soul: 100000, depth: 32,
  name: 200, command: 4000, role: 1000,
};
const ID = /^[A-Za-z0-9_-]{1,64}$/; // same grammar as herd-export.js
const SOUL = /^[a-z0-9-]{1,64}$/;
const HARNESSES = ["claude", "codex", "pi"];
const HOSTS = ["github.com", "gitlab.com"];

// ---- URL parser (4.6, R2, D9). Zero IO. A refusal is {ok:false, error, message}; the message is fixed text and never echoes the input.

const refuse = (error, message) => ({ ok: false, error, message });
const SEG = /^[A-Za-z0-9._+@=,~-]+$/;

// Every way to cut the part after "tree/" into branch and folder. The first branch segment is the primary reading;
// with more than one reading the answer is ambiguous and the check must ask the remote (D9). Nothing here guesses.
const splits = (repo, rest) => rest.map((_, i) => ({ repo, branch: rest.slice(0, i + 1).join("/"), folder: rest.slice(i + 1).join("/") }));

export function parseUrl(input) {
  if (typeof input !== "string") return refuse("input", "Enter the repository link as text.");
  if (/^\s*$/.test(input)) return refuse("blank", "Enter a repository link.");
  if (/[\u0000- \u007f\\]/.test(input)) return refuse("chars", "The link has spaces, control characters or a backslash.");
  if (input.slice(0, 8).toLowerCase() !== "https://") return refuse("scheme", "Only https:// links are accepted.");
  const rest = input.slice(8);
  if (rest.includes("?")) return refuse("query", "A link with a query (?) is not accepted.");
  if (rest.includes("#")) return refuse("fragment", "A link with a fragment (#) is not accepted.");
  const slash = rest.indexOf("/");
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  const path = slash === -1 ? "" : rest.slice(slash);
  if (authority.includes("@")) return refuse("userinfo", "A link with a user name or password is not accepted.");
  if (authority.startsWith("[") || /^[0-9a-fx.]+$/i.test(authority)) return refuse("ip", "An IP address is not accepted; use a github.com or gitlab.com link.");
  if (authority.includes(":")) return refuse("port", "A link with a port is not accepted.");
  const host = authority.toLowerCase();
  if (!HOSTS.includes(host)) return refuse("host", "Only github.com and gitlab.com are accepted.");
  if (path.includes("%")) return refuse("encoded", "A link with encoded characters (%) in the path is not accepted.");
  const segs = path.split("/").slice(1);
  if (segs.length && segs[segs.length - 1] === "") segs.pop();
  if (segs.some((s) => s === "")) return refuse("path", "The path has an empty part.");
  if (segs.some((s) => s === "." || s === "..")) return refuse("traversal", "A path with . or .. is not accepted.");
  if (segs.some((s) => !SEG.test(s) || s.toLowerCase() === ".git")) return refuse("path", "The path has a part that is not accepted.");
  if (segs.length < 2) return refuse("path", "The link must name an owner and a repository.");

  let readings; // [{repo, rest[]}] one per way to read where the repository ends
  if (host === "github.com") {
    if (segs.length === 2) readings = [{ repo: segs.slice(0, 2), rest: null }];
    else if (segs[2] === "tree" && segs.length > 3) readings = [{ repo: segs.slice(0, 2), rest: segs.slice(3) }];
    else return refuse("path", "Use the repository link or a /tree/<branch>/<folder> link.");
  } else {
    const dash = segs.indexOf("-");
    if (dash !== -1) {
      if (dash < 2 || segs[dash + 1] !== "tree" || segs.length <= dash + 2) return refuse("path", "Use the repository link or a /-/tree/<branch>/<folder> link.");
      readings = [{ repo: segs.slice(0, dash), rest: segs.slice(dash + 2) }];
    } else if (segs.includes("tree", 2)) {
      // The older /tree/ form without /-/: the subgroup and the repository cannot be told apart from the text.
      readings = segs.flatMap((s, j) => (j >= 2 && s === "tree" && j < segs.length - 1 ? [{ repo: segs.slice(0, j), rest: segs.slice(j + 1) }] : []));
      if (!readings.length) return refuse("path", "Use the repository link or a /-/tree/<branch>/<folder> link.");
    } else readings = [{ repo: segs, rest: null }];
  }
  const nameOf = (parts) => { const p = parts.slice(); if (p[p.length - 1].length > 4 && p[p.length - 1].toLowerCase().endsWith(".git")) p[p.length - 1] = p[p.length - 1].slice(0, -4); return p.join("/"); };
  if (readings[0].rest === null) {
    const repo = nameOf(readings[0].repo);
    return { ok: true, host, repo, branch: null, folder: "", defaultBranch: true, ambiguous: false, candidates: [{ repo, branch: null, folder: "" }] };
  }
  const candidates = readings.flatMap((r) => splits(nameOf(r.repo), r.rest)).filter((c) => !c.branch.startsWith("-"));
  if (!candidates.length) return refuse("ref", "A branch name that starts with - is not accepted.");
  const [first] = candidates;
  return { ok: true, host, repo: first.repo, branch: first.branch, folder: first.folder, defaultBranch: false, ambiguous: candidates.length > 1, candidates };
}

// ---- factory parser (4.1 to 4.5, R6, R7)

class Refusal extends Error { constructor(rule, message, key) { super(message); this.rule = rule; this.key = key; } }
const fail = (rule, message) => { throw new Refusal(rule, message); };

const CTRL_FM = /[\u0000-\u0009\u000b-\u001f\u007f]/;
const CTRL_BODY = /[\u0000-\u0008\u000b-\u001f\u007f]/;
const KEY_LINE = /^([^:\s][^:\s]*):(?: (.*))?$/;
const KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const INT = /^(0|-?[1-9][0-9]{0,8})$/;

// One value of the allowed subset: a plain scalar, a quoted string or an integer. Returns {t, v}. Never echoes the value.
function scalar(raw) {
  const v = raw.trim();
  if (v === "" || v[0] === "#") return { t: "str", v: "" };
  const c = v[0];
  if (c === "&") fail("anchor", "anchors (&) are not allowed");
  if (c === "*") fail("alias", "aliases (*) are not allowed");
  if (c === "!") fail("tag", "tags (!) are not allowed");
  if (c === "{" || c === "[") fail("flow", "flow maps and lists ({ } [ ]) are not allowed");
  if (c === "|" || c === ">") fail("block-scalar", "block scalars (| >) are not allowed");
  if (c === "%" || c === "@" || c === "`") fail("syntax", "an unsupported value indicator");
  if (/^(?:[-?:](?:\s|$)|[,\]}])/.test(v)) fail("syntax", "a plain value cannot start with an indicator (- ? : , ] }); quote it");
  if (c === '"' || c === "'") {
    let out = "", i = 1;
    for (; i < v.length; i++) {
      const ch = v[i];
      if (c === '"' && ch === "\\") {
        const n = v[i + 1];
        if (n !== '"' && n !== "\\") fail("syntax", "an unsupported escape in a quoted string");
        out += n; i++;
      } else if (c === "'" && ch === "'" && v[i + 1] === "'") { out += "'"; i++; }
      else if (ch === c) break;
      else out += ch;
    }
    if (i >= v.length) fail("syntax", "a quoted string is not closed");
    if (v.slice(i + 1).trim() !== "") fail("syntax", "text after a quoted string");
    return { t: "str", v: out };
  }
  if (/: |:$/.test(v)) fail("syntax", "a value has a colon (mapping values are not allowed here); quote it");
  if (/ #/.test(v)) fail("comment", "a comment after a value; quote the value");
  if (v === "true" || v === "false") return { t: "bool", v: v === "true" };
  return INT.test(v) ? { t: "int", v: Number(v) } : { t: "str", v };
}

// A "key: value" line. Returns [key, valueText]. Names the rule for an anchor, alias, tag or merge key; never echoes the line.
function keyLine(l) {
  if (l[0] === "&") fail("anchor", "anchors (&) are not allowed");
  if (l[0] === "*") fail("alias", "aliases (*) are not allowed");
  if (l[0] === "!") fail("tag", "tags (!) are not allowed");
  const m = KEY_LINE.exec(l);
  if (!m) fail("syntax", "a line that is not key: value");
  if (m[1] === "<<") fail("merge", "merge keys (<<) are not allowed");
  if (!KEY.test(m[1])) fail("syntax", "a key with characters that are not allowed");
  return [m[1], m[2] ?? ""];
}

// Front matter to {map: Map(key -> {t, v}), members: [{agent, role}]|null}. `known` is the allowed key set.
function frontMatter(lines, known) {
  const map = new Map();
  let members = null;
  const live = (l) => l.trim() !== "" && l.trim()[0] !== "#";
  const indentOf = (l) => l.length - l.trimStart().length;
  for (const l of lines) {
    if (l.trim() === "...") fail("document", "extra documents (... or ---) are not allowed");
    if (indentOf(l) > LIMITS.depth * 2) fail("depth", `nesting deeper than ${LIMITS.depth} levels`);
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!live(l)) continue;
    if (indentOf(l) > 0 || l.startsWith("- ")) fail("syntax", "unexpected indentation or list item (nested values are not supported)");
    const [key, text] = keyLine(l);
    const isMembers = key === "members" && known.has("members");
    const val = scalar(text); // names flow, anchors and the like first
    if (isMembers && val.v !== "") fail("syntax", "members must be a block list of maps");
    if (map.has(key)) fail("duplicate", `duplicate key ${shown(key)}`);
    if (!known.has(key)) fail("unknown-key", `unknown key ${shown(key)}`);
    if (!isMembers) { map.set(key, val); continue; }
    map.set(key, { t: "list", v: null });
    members = [];
    let itemIndent = -1, item = null;
    const close = () => {
      if (!item) return;
      if (!item.has("agent")) fail("missing", "missing key agent in a member");
      members.push({ agent: item.get("agent"), role: item.has("role") ? item.get("role") : "" });
      if (members.length > LIMITS.members) fail("limit", `more than ${LIMITS.members} members`);
      item = null;
    };
    while (i + 1 < lines.length) {
      const n = lines[i + 1];
      if (!live(n)) { i++; continue; }
      const ind = indentOf(n);
      if (ind === 0 && !n.startsWith("- ")) break;
      i++;
      const dash = /^( *)- (.*)$/.exec(n);
      let content;
      if (dash) {
        if (itemIndent === -1) itemIndent = dash[1].length;
        else if (dash[1].length !== itemIndent) fail("syntax", "unexpected indentation in members");
        close();
        item = new Map();
        content = dash[2];
        if (!/^[^:\s][^:\s]*:(?: |$)/.test(content)) fail("syntax", "each member must be a map with agent and role");
      } else {
        if (!item || ind !== itemIndent + 2) fail("syntax", "unexpected indentation in members");
        content = n.trim();
      }
      const [k, t] = keyLine(content);
      const s = scalar(t);
      if (item.has(k)) fail("duplicate", `duplicate key ${shown(k)}`);
      if (k !== "agent" && k !== "role") fail("unknown-key", `unknown key ${shown(k)}`);
      item.set(k, String(s.v));
    }
    close();
  }
  return { map, members };
}

// Splits "---\n<front matter>\n---\n<body>" (text already has LF only). Returns {fm: string[], body}.
function split(text) {
  if (!text.startsWith("---\n")) fail("front-matter", "missing front matter (the file must start with ---)");
  const lines = text.slice(4).split("\n");
  const end = lines.indexOf("---");
  if (end === -1) fail("front-matter", "front matter is not closed with ---");
  const fm = lines.slice(0, end);
  const body = lines.slice(end + 1).join("\n");
  if (CTRL_FM.test(fm.join("\n"))) fail("control", "control characters are not allowed in front matter");
  if (CTRL_BODY.test(body)) fail("control", "control characters are not allowed in the text");
  return { fm, body };
}

const need = (map, key) => { if (!map.has(key)) fail("missing", `missing key ${key}`); return map.get(key); };
const str = (map, key, max) => {
  const f = need(map, key);
  const v = typeof f.v === "string" ? f.v : String(f.v);
  if (f.t === "list" || v.trim() === "" || v.length > max) fail("field", `${key} must be 1 to ${max} characters`);
  return v;
};
const int = (map, key, min) => {
  const f = need(map, key);
  if (f.t !== "int" || f.v < min) fail("field", `${key} must be a whole number, ${min} or more`);
  return f.v;
};
const optStr = (map, key, max) => (map.has(key) ? str(map, key, max) : undefined);
const optBool = (map, key) => {
  if (!map.has(key)) return undefined;
  const f = map.get(key);
  if (f.t !== "bool") fail("field", `${key} must be true or false`);
  return f.v;
};
const schema = (map) => { const f = need(map, "schema_version"); if (f.t !== "int" || f.v !== SCHEMA_VERSION) fail("schema", `schema_version must be ${SCHEMA_VERSION}`); };
const ident = (v, what) => { if (!ID.test(v)) fail("field", `${what} is not a valid id (letters, digits, _ and -, 1 to 64)`); return v; };
const KNOWN = {
  factory: new Set(["schema_version", "name", "description"]),
  agent: new Set(["schema_version", "id", "name", "role", "command", "version", "soul", "coordinator"]),
  squad: new Set(["schema_version", "id", "name", "leader", "members", "version"]),
};

const normalize = (t) => t.replace(/\r\n/g, "\n");

function pathProblem(p) {
  if (typeof p !== "string" || p === "") return "is empty";
  if (/[\u0000-\u001f\u007f\\%]/.test(p)) return "has control characters, a backslash or an encoded character";
  if (p.startsWith("/")) return "is absolute";
  const parts = p.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return "has an empty or traversal part";
  if (parts.some((s) => s.toLowerCase() === ".git")) return "is inside .git";
  return "";
}

export function parseFactory(files) {
  const errors = [];
  const warnings = [];
  const err = (path, rule, message) => { if (errors.length < 50) errors.push({ path: shown(path), rule, message }); };
  if (files === null || typeof files !== "object" || Array.isArray(files)) return { ok: false, errors: [{ path: "", rule: "input", message: "the files must be a map of path to text" }] };

  const paths = Object.keys(files).sort();
  if (paths.length > LIMITS.entries) return { ok: false, errors: [{ path: "", rule: "limit", message: `more than ${LIMITS.entries} entries` }] };
  let total = 0;
  const folded = new Map();
  for (const p of paths) {
    const bad = pathProblem(p);
    if (bad) { err(p, "path", `path ${bad}`); continue; }
    const lc = p.toLowerCase();
    if (folded.has(lc)) err(p, "case", `paths that differ only by case: ${shown(folded.get(lc))} and ${shown(p)}`); else folded.set(lc, p);
    if (typeof files[p] !== "string") { err(p, "input", "the file must be text"); continue; }
    const bytes = utf8Bytes(files[p]);
    if (bytes > LIMITS.fileBytes) err(p, "limit", "file larger than 1 MiB");
    total += bytes;
  }
  if (total > LIMITS.totalBytes) err("", "limit", "total larger than 2 MiB");
  if (errors.length) return { ok: false, errors };

  const ignored = [];
  const agentFiles = [], squadFiles = [];
  let factoryFile = null, herdFile = null;
  for (const p of paths) {
    let m;
    if (p === "factory.md") factoryFile = p;
    else if (p === "agents/_herd.md") herdFile = p;
    else if ((m = /^agents\/([^/]+)\.md$/.exec(p))) agentFiles.push([p, m[1]]);
    else if ((m = /^squads\/([^/]+)\.md$/.exec(p))) squadFiles.push([p, m[1]]);
    else ignored.push(p);
  }
  if (agentFiles.length > LIMITS.agents) err("agents", "limit", `more than ${LIMITS.agents} agents`);
  if (squadFiles.length > LIMITS.squads) err("squads", "limit", `more than ${LIMITS.squads} squads`);
  if (errors.length) return { ok: false, errors };

  const guard = (p, fn) => { try { return fn(); } catch (e) { if (e instanceof Refusal) { err(p, e.rule, e.message); return null; } throw e; } };

  let factory = null;
  if (!factoryFile) err("factory.md", "missing", "factory.md is missing");
  else factory = guard(factoryFile, () => {
    const { fm } = split(normalize(files[factoryFile]));
    const { map } = frontMatter(fm, KNOWN.factory);
    schema(map);
    const out = { name: str(map, "name", LIMITS.name) };
    const d = optStr(map, "description", 100000);
    if (d !== undefined) out.description = d;
    return out;
  });

  const soulText = (p, body) => { if (body.length > LIMITS.soul) fail("limit", `soul text longer than ${LIMITS.soul} characters`); return body; };
  const raw = new Map(); // agent id -> {agent, own body or "", reuse}
  for (const [p, name] of agentFiles) guard(p, () => {
    ident(name, "the file name");
    const { fm, body } = split(normalize(files[p]));
    const { map } = frontMatter(fm, KNOWN.agent);
    schema(map);
    const id = ident(str(map, "id", 64), "id");
    if (id !== name) fail("id", "id does not equal the file name");
    const agent = { id, name: str(map, "name", LIMITS.name), role: str(map, "role", LIMITS.role), command: str(map, "command", LIMITS.command), version: int(map, "version", 1), instructions: "" };
    const coordinator = optBool(map, "coordinator");
    if (coordinator === true) agent.coordinator = true;
    if (/[\n]/.test(agent.role)) fail("field", "role must be one line");
    const reuse = optStr(map, "soul", 64);
    if (reuse !== undefined) { ident(reuse, "soul"); if (body.trim() !== "") fail("soul", "an agent with soul set must have an empty body"); }
    let own = "";
    if (reuse === undefined && body.trim() !== "") {
      if (!SOUL.test(id)) fail("soul", "this id cannot name a soul text (lowercase letters, digits and - only); keep the body empty or rename the file");
      own = soulText(p, body);
    }
    const harness = agent.command.trim().split(/\s+/)[0] ?? "";
    if (!HARNESSES.includes(harness.slice(harness.lastIndexOf("/") + 1))) warnings.push({ path: p, rule: "unknown-harness", message: "the command does not start with a known harness (claude, codex, pi)" });
    raw.set(id, { agent, own, reuse, path: p });
    return null;
  });

  const squadsRaw = [];
  for (const [p, name] of squadFiles) guard(p, () => {
    ident(name, "the file name");
    const { fm, body } = split(normalize(files[p]));
    const { map, members } = frontMatter(fm, KNOWN.squad);
    schema(map);
    const id = ident(str(map, "id", 64), "id");
    if (id !== name) fail("id", "id does not equal the file name");
    if (!map.has("members")) fail("missing", "missing key members");
    const sq = { id, name: str(map, "name", LIMITS.name), leader: ident(str(map, "leader", 64), "leader"), version: int(map, "version", 1), members: members.map((m) => ({ agent: ident(m.agent, "member agent"), role: m.role })) };
    if (sq.members.some((m) => m.role.length > LIMITS.role || /[\u0000-\u001f]/.test(m.role))) fail("field", `a member role must be one line of ${LIMITS.role} characters at most`);
    if (body.trim() !== "") sq.description = body;
    squadsRaw.push({ squad: sq, path: p });
    return null;
  });

  let herd = null;
  if (herdFile) herd = guard(herdFile, () => {
    const t = normalize(files[herdFile]);
    if (CTRL_BODY.test(t)) fail("control", "control characters are not allowed in the text");
    return soulText(herdFile, t);
  });

  // Case collisions of ids and references (a case-folded duplicate of a path was already refused above, ids may still differ in the files' own text).
  for (const [kind, list] of [["agent", [...raw.keys()]], ["squad", squadsRaw.map((s) => s.squad.id)]]) {
    const seen = new Map();
    for (const id of list) {
      const lc = id.toLowerCase();
      if (seen.has(lc)) err(`${kind}s/${id}.md`, "case", `${kind} ids that differ only by case: ${shown(seen.get(lc))} and ${shown(id)}`); else seen.set(lc, id);
    }
  }
  const marked = [...raw.values()].filter((r) => r.agent.coordinator === true);
  if (marked.length > 1) for (const r of marked.slice(1)) err(r.path, "coordinator", `more than one agent has coordinator: true (${shown(marked[0].agent.id)} and ${shown(r.agent.id)})`);
  const souls = {};
  for (const { agent, own, reuse, path } of raw.values()) {
    if (reuse !== undefined) {
      const t = raw.get(reuse);
      if (!t) err(path, "soul", `soul ${shown(reuse)} is not an agent in this factory`);
      else if (t.reuse !== undefined || t.own === "") err(path, "soul", `soul ${shown(reuse)} must name an agent that has its own soul text`);
      else agent.soul = reuse;
    } else if (own !== "") { agent.soul = agent.id; }
    if (own !== "") souls[agent.id] = own;
  }
  if (herd !== null && herdFile) souls._herd = herd;
  for (const { squad, path } of squadsRaw) {
    if (!raw.has(squad.leader)) err(path, "reference", `leader ${shown(squad.leader)} is not an agent in this factory`);
    for (const m of squad.members) if (!raw.has(m.agent)) err(path, "reference", `member ${shown(m.agent)} is not an agent in this factory`);
  }
  if (errors.length || factory === null) return { ok: false, errors: errors.length ? errors : [{ path: "factory.md", rule: "missing", message: "factory.md is invalid" }] };

  const agents = [...raw.values()].map((r) => r.agent).sort((a, b) => (a.id < b.id ? -1 : 1));
  const squads = squadsRaw.map((s) => s.squad).sort((a, b) => (a.id < b.id ? -1 : 1));
  return { ok: true, factory, agents, squads, souls, count: { agents: agents.length, squads: squads.length }, ignored, warnings };
}
