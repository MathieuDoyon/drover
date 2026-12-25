// Canonical copy lives in mods/_lib. Pure: export, validate, plan and apply agents + squads.
// No fs, no exec, no node:crypto. Facts that need IO (env files, local souls and their hashes) come in as inputs.
// Design: work folder agents-export/design.md, sections 1 and 2.
import { argv, utf8Bytes } from "./runs.js";

export const FORMAT = "drover-herdr.agents";
export const VERSION = 1;
export const MAX_BYTES = 1048576;
export const MAX_AGENTS = 200;
export const MAX_SQUADS = 100;
export const MAX_MEMBERS = 50;
const ID = /^[A-Za-z0-9_-]{1,64}$/; // the agent env contract (io.js hasAgentEnv); squads use the same grammar
const SOUL = /^[a-z0-9-]{1,64}$/;
const HASH = /^[0-9a-f]{64}$/;
const LIMIT = { name: 200, command: 4000, instructions: 100000, role: 1000 };
const HARNESSES = ["claude", "codex", "pi"];
const MAX_DEPTH = 32;
const MAX_COPY_TRIES = 1000;
const CHOICES = ["add", "skip", "keep", "copy", "overwrite"];
const WRITES = ["add", "copy", "overwrite"];
const ACTIONS = [...CHOICES, "blocked"];

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f]/;
const line = (v, max) => typeof v === "string" && v.trim() !== "" && v.length <= max && !CONTROL.test(v.trim());

// ---- sha-256 (the mod runtime has no node:crypto). Verified against known vectors and node:crypto in the tests.

const PRIMES = (() => { const p = []; for (let n = 2; p.length < 64; n++) if (p.every((q) => n % q)) p.push(n); return p; })();
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const K = PRIMES.map((p) => frac32(Math.cbrt(p)));
const H0 = PRIMES.slice(0, 8).map((p) => frac32(Math.sqrt(p)));

function utf8Slice(str, start, end) {
  const out = [];
  let n = 0;
  for (let i = start; i < end; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < end && (str.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { c = 0x10000 + ((c - 0xd800) << 10) + (str.charCodeAt(++i) - 0xdc00); }
    else if (c >= 0xd800 && c < 0xe000) c = 0xfffd; // a lone surrogate, as TextEncoder does
    if (c < 0x80) out[n++] = c;
    else if (c < 0x800) { out[n++] = 0xc0 | (c >> 6); out[n++] = 0x80 | (c & 63); }
    else if (c < 0x10000) { out[n++] = 0xe0 | (c >> 12); out[n++] = 0x80 | ((c >> 6) & 63); out[n++] = 0x80 | (c & 63); }
    else { out[n++] = 0xf0 | (c >> 18); out[n++] = 0x80 | ((c >> 12) & 63); out[n++] = 0x80 | ((c >> 6) & 63); out[n++] = 0x80 | (c & 63); }
  }
  return out;
}

function compressBlock(h, b, at) {
  const w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let t = 0; t < 16; t++) w[t] = ((b[at + 4 * t] << 24) | (b[at + 4 * t + 1] << 16) | (b[at + 4 * t + 2] << 8) | b[at + 4 * t + 3]) | 0;
  for (let t = 16; t < 64; t++) {
    const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
    const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
    w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
  }
  let [a, bb, c, d, e, f, g, hh] = h;
  for (let t = 0; t < 64; t++) {
    const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) | 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
    hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
  }
  h[0] = (h[0] + a) | 0; h[1] = (h[1] + bb) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
}

const hexHash = (h) => h.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
const compressBytes = (h, b) => { for (let at = 0; at + 64 <= b.length; at += 64) compressBlock(h, b, at); };
const takeBlock = (pending, h) => {
  while (pending.length >= 64) {
    compressBlock(h, pending, 0);
    pending.splice(0, 64);
  }
};
const finishHash = (pending, bytes, h) => {
  let padded = bytes;
  const add = (v) => { pending.push(v); padded++; takeBlock(pending, h); };
  add(0x80);
  while (padded % 64 !== 56) add(0);
  const bits = bytes * 8;
  const hi = Math.floor(bits / 4294967296), lo = bits >>> 0;
  for (const w of [hi, lo]) for (const v of [(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255]) add(v);
  return hexHash(h);
};

// Content-keyed memoization is safe here because the inputs are immutable strings. It is bounded so a long-running
// panel cannot grow it without limit; eviction only costs a recompute. The probe is a test seam (never used by UI code).
const HASH_CACHE_LIMIT = 1024;
const hashCache = new Map();
let hashProbe = null;
export function setHashProbe(fn) { hashProbe = typeof fn === "function" ? fn : null; }
const probeHash = (e) => { if (hashProbe) hashProbe(e); };
const cacheHit = (input, kind) => {
  if (!hashCache.has(input)) return undefined;
  const out = hashCache.get(input);
  probeHash({ kind, bytes: input.length, hit: true, input });
  return out;
};
const cachePut = (input, out) => {
  hashCache.delete(input);
  hashCache.set(input, out);
  while (hashCache.size > HASH_CACHE_LIMIT) hashCache.delete(hashCache.keys().next().value);
  return out;
};

const sha256Input = (input, store) => {
  const hit = cacheHit(input, "sync-hash");
  if (hit !== undefined) return hit;
  probeHash({ kind: "sync-hash", bytes: input.length, hit: false, input });
  const b = utf8Slice(input, 0, input.length);
  const bytes = b.length;
  const h = H0.slice();
  compressBytes(h, b);
  const pending = b.slice(Math.floor(b.length / 64) * 64);
  const out = finishHash(pending, bytes, h);
  return store ? cachePut(input, out) : out;
};
export function sha256(text) {
  return sha256Input(String(text), true);
}

const HASH_CHUNK_CHARS = 16384;

// The async form does the same hash in chunks of at most HASH_CHUNK_CHARS characters. `yielder` is a host primitive
// (cx.sleep(0) in the UI); when it is absent the result and chunking are unchanged, only no macrotask is inserted.
const sha256InputAsync = async (input, yielder, store) => {
  const hit = cacheHit(input, "sync-hash");
  if (hit !== undefined) return hit;
  probeHash({ kind: "async-input", bytes: input.length, hit: false, input });
  const h = H0.slice();
  let pending = [];
  let bytes = 0;
  for (let start = 0;;) {
    let end = Math.min(input.length, start + HASH_CHUNK_CHARS);
    if (end < input.length && end > start) {
      const c = input.charCodeAt(end - 1), n = input.charCodeAt(end);
      if (c >= 0xd800 && c < 0xdc00 && n >= 0xdc00 && n < 0xe000) end--; // never split a surrogate pair
    }
    const part = utf8Slice(input, start, end);
    bytes += part.length;
    const merged = new Array(pending.length + part.length);
    for (let i = 0; i < pending.length; i++) merged[i] = pending[i];
    for (let i = 0; i < part.length; i++) merged[pending.length + i] = part[i];
    compressBytes(h, merged);
    pending = merged.slice(Math.floor(merged.length / 64) * 64);
    probeHash({ kind: "async-chunk", bytes: end - start, input });
    if (end < input.length && typeof yielder === "function") await yielder();
    if (end >= input.length) break;
    start = end;
  }
  const hashed = finishHash(pending, bytes, h);
  const out = store ? cachePut(input, hashed) : hashed;
  if (typeof yielder === "function") await yielder();
  return out;
};
export async function sha256Async(text, yielder) {
  return sha256InputAsync(String(text), yielder, true);
}

// JSON with sorted keys: the same data gives the same text whatever the key order.
export function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map((x) => stableJson(x === undefined ? null : x)).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

// JSON-shaped deep equality without concatenating large stableJson copies. Object key order is insignificant and undefined object fields are absent,
// matching the comparisons stableJson was used for here.
export const sameJson = (a, b) => {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameJson(x === undefined ? null : x, b[i] === undefined ? null : b[i]));
  }
  if (isObj(a) || isObj(b)) {
    if (!isObj(a) || !isObj(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => own(b, k) && sameJson(a[k], b[k]));
  }
  return a === b;
};

// ---- secret scan. Best effort, no entropy heuristics. Rule names only; a value is never returned.
// The first group is the set of scripts/public-sync.sh; the rest was added by this feature. Patterns are built
// from parts so this file does not trip the public-sync leak scan itself.
const RULES = [
  ["github-token", new RegExp("gh" + "p_[A-Za-z0-9]{16,}")],
  ["github-pat", new RegExp("github" + "_pat_[A-Za-z0-9_]{20,}")],
  ["anthropic-key", new RegExp("sk-" + "ant-[A-Za-z0-9_-]{10,}")],
  ["private-key", new RegExp("-----BEGIN [A-Z ]*PRIVATE" + " KEY")],
  ["secret-assignment", /[A-Z0-9_]*(?:_API_KEY|_TOKEN|_SECRET) *= *[^ ]/],
  ["aws-key", /\bAKIA[0-9A-Z]{16}\b/],
  ["bearer-token", /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/],
  ["secret-flag", /--(?:api-key|token|password)(?:=|\s+)(?![-<$])\S{8,}/],
];
const SCAN_CACHE_LIMIT = 6144;
const scanCache = new Map();
export const scanSecrets = (text) => {
  if (typeof text !== "string") return [];
  if (text.length < 256) return RULES.filter(([, re]) => re.test(text)).map(([name]) => name);
  if (scanCache.has(text)) return scanCache.get(text).slice();
  const out = RULES.filter(([, re]) => re.test(text)).map(([name]) => name);
  scanCache.delete(text);
  scanCache.set(text, out);
  while (scanCache.size > SCAN_CACHE_LIMIT) scanCache.delete(scanCache.keys().next().value);
  return out.slice();
};
export async function scanSecretsAsync(text, yielder) {
  const cacheable = typeof text === "string" && text.length >= 256;
  const hit = cacheable && scanCache.has(text);
  const out = scanSecrets(text);
  if (!hit && cacheable && typeof yielder === "function") await yielder();
  return out;
}

// Small deterministic text-scan memos for the repeated plan rebuilds. Inputs are immutable strings; booleans and copied argv arrays
// keep each caller independent. Short values are cheap enough to compute directly and are kept out of the bounded caches.
const TEXT_SCAN_LIMIT = 512;
const boolMemo = (cache, text, fn) => {
  if (typeof text !== "string") return false;
  if (text.length < 256) return fn(text);
  if (cache.has(text)) return cache.get(text);
  const out = fn(text);
  cache.delete(text);
  cache.set(text, out);
  while (cache.size > TEXT_SCAN_LIMIT) cache.delete(cache.keys().next().value);
  return out;
};
const homePathCache = new Map();
const localPathCache = new Map();
const argvCache = new Map();
const argvMemo = (command) => {
  const text = String(command ?? "");
  if (text.length < 256) return argv(text);
  if (argvCache.has(text)) return argvCache.get(text).slice();
  const out = argv(text);
  argvCache.delete(text);
  argvCache.set(text, out);
  while (argvCache.size > TEXT_SCAN_LIMIT) argvCache.delete(argvCache.keys().next().value);
  return out.slice();
};
// A home folder with a user name is privacy, not a secret: a warning.
export const homePath = (text) => boolMemo(homePathCache, text, (x) => /\/(?:Users|home)\/[A-Za-z0-9._-]+/.test(x));

// A local file path the export does not carry: ~/… or an absolute path of two or more parts. One part (/loop) is a command, not a file;
// a path after a word character, a dot, a colon or a slash (and/or, urls, 2026/11/16, src/lib) is not one either.
export const localPath = (text) => boolMemo(localPathCache, text, (x) => /(?<![\w./:~-])(?:~\/[^\s"'`)\]},;]+|\/[A-Za-z0-9._~-]+\/[^\s"'`)\]},;]*)/.test(x));

// The program of a known harness may sit at any path (/opt/bin/pi): that is how it is started, not a file the agent reads.
const commandPath = (command) => {
  const a = argvMemo(command);
  return localPath((HARNESSES.includes(String(a[0] ?? "").slice(String(a[0] ?? "").lastIndexOf("/") + 1)) ? a.slice(1) : a).join(" "));
};

// The exporter's home folder becomes ~, only where a path part starts and ends (a sibling folder whose name merely starts with the home name is left alone). Pure: home is an input.
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function tildify(text, home, tokenOnly = false) {
  if (typeof text !== "string" || typeof home !== "string") return text;
  const h = home.replace(/\/+$/, "");
  if (!h.startsWith("/") || h.length < 2) return text;
  // Start: not after a letter, digit, _ . / ~ + - (any script). End: the text ends, or a / whitespace quote or punctuation follows,
  // or a full stop that ends a sentence. Anything else continues the folder name (me\u00e9, me+backup, me2, me.bak).
  // A command is rewritten only where import expands it again: the home starts a whitespace-separated token and is the whole token or its folder.
  if (tokenOnly) return text.replace(new RegExp(`(?<=^|\\s)${escRe(h)}(?=$|[\\s/])`, "gu"), "~");
  return text.replace(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_./~+-])${escRe(h)}(?=$|[\\s/"'\`)\\]},;:>]|\\.(?=\\s|$))`, "gu"), "~");
}

// Import side: a ~ or ~/… token of a command (argv splits on whitespace, nothing expands ~) becomes the receiver's home.
// Returns { command, missing }: missing = there is a ~/ token and no usable home, so it stays.
const homeOf = (home) => (typeof home === "string" && !CONTROL.test(home) ? home.replace(/\/+$/, "") : "");
export function expandHome(command, home) {
  const h = homeOf(home);
  const has = /(^|\s)~(?=\/|\s|$)/.test(command);
  if (!has) return { command, missing: false };
  if (!h.startsWith("/")) return { command, missing: true };
  return { command: command.replace(/(^|\s)~(?=\/|\s|$)/g, (_m, pre) => `${pre}${h}`), missing: false };
}

// Text shown in a diagnostic: an id or a name that looks like a secret is hidden, the scan sees the same text.
export const shown = (v) => (scanSecrets(String(v ?? "")).length ? "(hidden: looks like a secret)" : String(v ?? ""));

// Problems of one agent or squad, as [{field, rule}]. Used by export (blocked) and import (row blocked).
const secretsOf = (pairs) => pairs.flatMap(([field, text]) => scanSecrets(text).map((rule) => ({ field, rule })));
const agentSecrets = (a) => secretsOf([["name", a.name], ["command", a.command], ["instructions", a.instructions]]);
// Ids and references are scanned too: an id that fits the grammar can still look like a token, and it is written to the file.
const idSecrets = (x) => secretsOf([["id", x.id]]);
const squadSecrets = (s) => secretsOf([["name", s.name], ["leader", s.leader], ...(Array.isArray(s.members) ? s.members : []).flatMap((m) => [["role", m?.role], ["agent", m?.agent]])]);
export function scanItems({ agents = [], squads = [] }) {
  return [
    ...agents.flatMap((a) => [...idSecrets(a), ...agentSecrets(a)].map((h) => ({ id: a.id, ...h }))),
    ...squads.flatMap((s) => [...idSecrets(s), ...squadSecrets(s)].map((h) => ({ id: s.id, ...h }))),
  ];
}

// ---- env audit: the log holds names only. Replay it to know which variables an agent currently has.
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
function envNamesOf(log) {
  const names = new Set();
  for (const l of Array.isArray(log) ? log : []) {
    const m = typeof l === "string" ? l.match(/^\S+ (set|clear)(?: (.*))?$/) : null;
    if (!m) continue;
    // The editor logs the complete environment on each save: a set replaces the names, a clear empties them.
    names.clear();
    if (m[1] === "set" && m[2]) m[2].split(", ").filter((n) => ENV_NAME.test(n)).forEach((n) => names.add(n));
  }
  return [...names].sort();
}

const validCfg = (c) => isObj(c) && Array.isArray(c.agents) && Array.isArray(c.squads);
const digestOf = (c) => sha256(stableJson(c));

// ---- export

export function exportHerd(cfg, opts = {}) {
  if (!validCfg(cfg)) return { error: "No agents to export" };
  if (cfg.agents.some((a) => a?.coordinator !== undefined && typeof a.coordinator !== "boolean")) return { error: "Main coordinator markers must be true or false" };
  if (cfg.agents.filter((a) => a?.coordinator === true).length > 1) return { error: "More than one agent is marked Main coordinator" };
  const all = opts.agents === undefined && opts.squads === undefined;
  const wantAgents = new Set(all ? cfg.agents.map((a) => a.id) : opts.agents ?? []);
  const wantSquads = new Set(all ? cfg.squads.map((s) => s.id) : opts.squads ?? []);
  for (const id of wantAgents) if (!cfg.agents.some((a) => a.id === id)) return { error: `No agent ${shown(id)}` };
  for (const id of wantSquads) {
    const s = cfg.squads.find((x) => x.id === id);
    if (!s) return { error: `No squad ${shown(id)}` };
    for (const ref of [s.leader, ...s.members.map((m) => m.agent)]) {
      if (!cfg.agents.some((a) => a.id === ref)) return { error: `Squad ${shown(s.name)} names a missing agent` };
      wantAgents.add(ref);
    }
  }
  if (!wantAgents.size && !wantSquads.size) return { error: "Nothing selected to export" };
  const agents = cfg.agents.filter((a) => wantAgents.has(a.id));
  const squads = cfg.squads.filter((s) => wantSquads.has(s.id));

  const blocked = [];
  const warnings = [];
  const souls = isObj(opts.souls) ? opts.souls : {};
  const outAgents = agents.map((a) => {
    const id = String(a.id);
    if (!ID.test(id)) blocked.push({ id, field: "id", rule: "id-contract" });
    for (const h of [...idSecrets(a), ...agentSecrets(a)]) blocked.push({ id, ...h });
    const command = tildify(String(a.command ?? ""), opts.home, true), instructions = tildify(String(a.instructions ?? ""), opts.home);
    for (const [field, text] of [["command", command], ["instructions", instructions]]) {
      if (homePath(text)) warnings.push({ id, field, rule: "home-path" });
      if (field === "command" ? commandPath(text) : localPath(text)) warnings.push({ id, field, rule: "local-path" });
    }
    const hash = typeof a.soul === "string" && own(souls, a.soul) ? souls[a.soul] : null;
    const soulOk = typeof a.soul === "string" && SOUL.test(a.soul) && typeof hash === "string" && HASH.test(hash);
    if (a.soul && !soulOk) warnings.push({ id, field: "soul", rule: "soul-missing" });
    const needs = envNamesOf(a.envLog).length;
    return { id, name: String(a.name ?? ""), ...(soulOk ? { soul: a.soul, soulHash: hash } : {}), command, instructions, ...(a.coordinator === true ? { coordinator: true } : {}), ...(needs ? { needsEnv: needs } : {}) };
  });
  const outSquads = squads.map((s) => {
    const id = String(s.id);
    if (!ID.test(id)) blocked.push({ id, field: "id", rule: "id-contract" });
    for (const h of [...idSecrets(s), ...squadSecrets(s)]) blocked.push({ id, ...h });
    return { id, name: String(s.name ?? ""), leader: s.leader, members: s.members.map((m) => ({ agent: m.agent, role: String(m.role ?? "") })) };
  });
  if (blocked.length) return { blocked };
  const at = new Date(opts.now ?? 0);
  if (Number.isNaN(at.getTime())) return { error: "Bad export time" };
  const data = { format: FORMAT, version: VERSION, exported: at.toISOString(), app: String(opts.app ?? ""), agents: outAgents, squads: outSquads };
  return { file: JSON.stringify(data, null, 2), warnings, agents: outAgents.length, squads: outSquads.length };
}

// ---- import: read and validate the file

function badKey(v, depth = 0) {
  if (depth > MAX_DEPTH) return "deep";
  if (Array.isArray(v)) { for (const x of v) { const r = badKey(x, depth + 1); if (r) return r; } return null; }
  if (!isObj(v)) return null;
  for (const k of Object.keys(v)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") return "proto";
    const r = badKey(v[k], depth + 1);
    if (r) return r;
  }
  return null;
}

function readFileUncached(text, supported) {
  if (typeof text !== "string") return { errors: ["The file is not text"] };
  if (utf8Bytes(text) > MAX_BYTES) return { errors: ["The file is larger than 1 MB"] };
  let d;
  try { d = JSON.parse(text); } catch { return { errors: ["The file is not valid JSON"] }; }
  const bad = badKey(d);
  if (bad === "deep") return { errors: ["The file is nested too deeply"] };
  if (bad) return { errors: ["The file has a forbidden key (__proto__, constructor or prototype)"] };
  if (!isObj(d) || d.format !== FORMAT) return { errors: [`Not a ${FORMAT} file`] };
  if (!Number.isInteger(d.version) || d.version < 1) return { errors: ["The file has no valid version"] };
  if (d.version > supported) return { errors: [`The file is version ${d.version}; this Drover reads up to ${supported}. Update Drover`] };
  const agents = d.agents ?? [], squads = d.squads ?? [];
  if (!Array.isArray(agents) || !Array.isArray(squads)) return { errors: ["agents and squads must be lists"] };
  if (agents.length > MAX_AGENTS) return { errors: [`More than ${MAX_AGENTS} agents`] };
  if (squads.length > MAX_SQUADS) return { errors: [`More than ${MAX_SQUADS} squads`] };
  if (squads.some((s) => isObj(s) && Array.isArray(s.members) && s.members.length > MAX_MEMBERS)) return { errors: [`A squad has more than ${MAX_MEMBERS} members`] };
  for (const [kind, list] of [["agent", agents], ["squad", squads]]) {
    const seen = new Set();
    for (const x of list) {
      if (!isObj(x) || typeof x.id !== "string" || !ID.test(x.id)) continue;
      if (seen.has(x.id)) return { errors: [`Two ${kind}s share the id ${shown(x.id)}`] };
      seen.add(x.id);
    }
  }
  if (agents.filter((a) => isObj(a) && a.coordinator === true).length > 1) return { errors: ["More than one agent is marked Main coordinator"] };
  return { agents, squads };
}

// readFile is private to plan/apply, and plan never mutates the parsed arrays. Memoizing the immutable input text removes
// repeated byte counting, JSON parsing and contract validation from the confirm-time authoritative rebuild.
const READ_FILE_CACHE_LIMIT = 4;
const readFileCache = new Map();
function readFile(text, supported) {
  let inner = readFileCache.get(text);
  if (inner?.has(supported)) return inner.get(supported);
  const out = readFileUncached(text, supported);
  if (!inner) {
    inner = new Map();
    readFileCache.delete(text);
    readFileCache.set(text, inner);
    while (readFileCache.size > READ_FILE_CACHE_LIMIT) readFileCache.delete(readFileCache.keys().next().value);
  }
  inner.set(supported, out);
  return out;
}

const problem = (code, field) => ({ code, ...(field ? { field } : {}) });

// Builds the agent from the allowed fields only. problems = what makes the row unusable.
function cleanAgent(raw) {
  const problems = [];
  if (!isObj(raw)) return { item: null, problems: [problem("bad-item")] };
  const idOk = typeof raw.id === "string" && ID.test(raw.id);
  if (!idOk) problems.push(problem("bad-id", "id"));
  const str = (field, max, single = true) => {
    const v = raw[field];
    if (typeof v !== "string" || v.trim() === "" || v.length > max || (single ? CONTROL.test(v.trim()) : v.includes("\0"))) { problems.push(problem("bad-field", field)); return ""; }
    return v.trim();
  };
  const name = str("name", LIMIT.name);
  const command = str("command", LIMIT.command);
  if (command && !argvMemo(command).length) problems.push(problem("bad-field", "command"));
  let instructions = "";
  if (raw.instructions !== undefined && raw.instructions !== null) {
    if (typeof raw.instructions !== "string" || raw.instructions.length > LIMIT.instructions || raw.instructions.includes("\0")) problems.push(problem("bad-field", "instructions"));
    else instructions = raw.instructions.trim();
  }
  let soul;
  if (raw.soul !== undefined && raw.soul !== null && raw.soul !== "") {
    if (typeof raw.soul !== "string") problems.push(problem("bad-field", "soul"));
    else soul = raw.soul;
  }
  const soulHash = typeof raw.soulHash === "string" && HASH.test(raw.soulHash) ? raw.soulHash : undefined;
  const needsEnv = Number.isInteger(raw.needsEnv) && raw.needsEnv > 0 && raw.needsEnv <= 100 ? raw.needsEnv : undefined;
  let coordinator = false;
  if (raw.coordinator !== undefined) {
    if (typeof raw.coordinator !== "boolean") problems.push(problem("bad-field", "coordinator"));
    else coordinator = raw.coordinator;
  }
  return { item: { id: idOk ? raw.id : "", name, ...(soul ? { soul } : {}), ...(soulHash ? { soulHash } : {}), command, instructions, ...(coordinator ? { coordinator: true } : {}), ...(needsEnv ? { needsEnv } : {}) }, problems };
}

function cleanSquad(raw) {
  const problems = [];
  if (!isObj(raw)) return { item: null, problems: [problem("bad-item")] };
  const idOk = typeof raw.id === "string" && ID.test(raw.id);
  if (!idOk) problems.push(problem("bad-id", "id"));
  const name = line(raw.name, LIMIT.name) ? raw.name.trim() : (problems.push(problem("bad-field", "name")), "");
  const leader = typeof raw.leader === "string" && ID.test(raw.leader) ? raw.leader : (problems.push(problem("bad-field", "leader")), "");
  const members = [];
  const list = raw.members ?? [];
  if (!Array.isArray(list)) problems.push(problem("bad-field", "members"));
  else for (const m of list) {
    const role = isObj(m) && (m.role === undefined || m.role === null ? "" : m.role);
    if (!isObj(m) || typeof m.agent !== "string" || !ID.test(m.agent) || typeof role !== "string" || role.length > LIMIT.role || role.includes("\0")) { problems.push(problem("bad-field", "members")); break; }
    members.push({ agent: m.agent, role: role.trim() });
  }
  return { item: { id: idOk ? raw.id : "", name, leader, members }, problems };
}

// ---- factory input (F2): the same planner, fed by the parsed factory instead of a JSON file.
// factory = { origin: {url, commit}, agents: [{id, name, command, soul?, version}], squads: [{id, name, leader, members, version}], souls: {name: text, _herd?: text} }
// (the shape of parseFactory plus the source). Extra instructions are never read from it: the factory has none to import.

const COMMIT = /^[0-9a-f]{7,64}$/;
const SOUL_KEY = /^(?:_herd|[a-z0-9-]{1,64})$/;

function readFactory(f) {
  const bad = (m) => ({ error: m });
  if (!isObj(f)) return bad("The factory data is not valid");
  const o = f.origin;
  if (!isObj(o) || !line(o.url, 2000) || typeof o.commit !== "string" || !COMMIT.test(o.commit)) return bad("The factory source is not valid");
  if (scanSecrets(o.url).length) return bad("The factory source is not valid");
  if (!Array.isArray(f.agents) || !Array.isArray(f.squads) || !isObj(f.souls)) return bad("The factory data is not valid");
  const versions = { agent: {}, squad: {} };
  for (const [kind, list] of [["agent", f.agents], ["squad", f.squads]]) for (const x of list) if (isObj(x) && typeof x.id === "string") versions[kind][x.id] = Number.isInteger(x.version) && x.version > 0 ? x.version : 1;
  const souls = {};
  for (const k of Object.keys(f.souls).sort()) souls[k] = f.souls[k];
  return { origin: { url: o.url, commit: o.commit }, versions, souls };
}

// The JSON file a factory stands for: allowed fields only, no instructions. The soul hash is the one an export carries (soul text + shared rules).
export function factoryFile(f) {
  const souls = isObj(f?.souls) ? f.souls : {};
  const herd = typeof souls._herd === "string" ? souls._herd : "";
  const agents = (Array.isArray(f?.agents) ? f.agents : []).map((a) => {
    const soul = isObj(a) && typeof a.soul === "string" ? a.soul : undefined;
    const text = soul !== undefined && own(souls, soul) ? souls[soul] : undefined;
    return { id: a?.id, name: a?.name, ...(soul !== undefined ? { soul } : {}), ...(typeof text === "string" ? { soulHash: soulHash(text, herd) } : {}), command: a?.command, instructions: "", ...(a?.coordinator === true ? { coordinator: true } : {}) };
  });
  const squads = (Array.isArray(f?.squads) ? f.squads : []).map((s) => ({ id: s?.id, name: s?.name, leader: s?.leader, members: s?.members }));
  return JSON.stringify({ format: FORMAT, version: VERSION, exported: "1970-01-01T00:00:00.000Z", app: "factory", agents, squads });
}

// The local facts a factory confirm binds: the soul hashes and the text of every local soul.
// legacySouls: the names whose text was read from the legacy installed mod file (no data copy). Bound too, so a data copy that appears is a change.
const legacyOf = (ctx) => (Array.isArray(ctx?.legacySouls) ? ctx.legacySouls.filter((n) => typeof n === "string").sort() : []);
const factsInput = (ctx) => {
  const legacy = legacyOf(ctx);
  return stableJson({ souls: isObj(ctx.localSouls) ? ctx.localSouls : {}, texts: Object.fromEntries(Object.keys(ctx.localSoulTexts).map((k) => [k, sha256(String(ctx.localSoulTexts[k]))])), ...(legacy.length ? { legacy } : {}) });
};
const factsOf = (ctx) => (isObj(ctx?.localSoulTexts) ? sha256(factsInput(ctx)) : null);

export function factoryPlan(cfg, factory, ctx = {}, choices = {}) {
  return plan(cfg, factoryFile(factory), { ...ctx, factory }, choices);
}

// Warm every large input a factory plan (and its confirm-time rebuild) will hash. This is preparation only:
// the synchronous planner still computes the same values; because the content cache is keyed by the exact input,
// those computations are cache hits in the runtime and full hashes in a caller that never warms them (CLI/tests).
export async function prewarmFactoryPlan(cfg, factory, ctx = {}, yielder) {
  const scan = async (v) => { if (typeof v === "string" && v.length >= 256) await scanSecretsAsync(v, yielder); };
  const souls = isObj(factory?.souls) ? factory.souls : {};
  for (const k of Object.keys(souls).sort()) await scan(souls[k]);
  for (const a of Array.isArray(factory?.agents) ? factory.agents : []) if (isObj(a)) {
    for (const k of ["name", "command", "instructions"]) await scan(a[k]);
    if (typeof a.command === "string" && a.command.length >= 256) { argvMemo(a.command); homePath(a.command); localPath(a.command); commandPath(a.command); }
  }
  for (const sq of Array.isArray(factory?.squads) ? factory.squads : []) if (isObj(sq)) {
    await scan(sq.name);
    for (const m of Array.isArray(sq.members) ? sq.members : []) if (isObj(m)) await scan(m.role);
  }
  if (validCfg(cfg)) await sha256Async(stableJson(cfg), yielder);
  const herd = typeof souls._herd === "string" ? souls._herd : "";
  for (const k of Object.keys(souls).sort()) if (typeof souls[k] === "string") await sha256Async(souls[k], yielder);
  for (const a of Array.isArray(factory?.agents) ? factory.agents : []) {
    const soul = isObj(a) && typeof a.soul === "string" ? a.soul : undefined;
    const text = soul !== undefined && own(souls, soul) ? souls[soul] : undefined;
    if (typeof text === "string") await soulHashAsync(text, herd, yielder);
  }
  if (isObj(ctx?.localSoulTexts)) for (const k of Object.keys(ctx.localSoulTexts).sort()) await sha256Async(String(ctx.localSoulTexts[k]), yielder);
  if (isObj(ctx?.localSoulTexts)) await sha256Async(factsInput(ctx), yielder);
  if (isObj(factory) && isObj(factory.origin) && Array.isArray(factory.agents) && Array.isArray(factory.squads) && isObj(factory.souls)) {
    const fileText = factoryFile(factory);
    const supported = ctx.supported ?? VERSION;
    if (!readFileCache.get(fileText)?.has(supported) && typeof yielder === "function") await yielder();
    readFile(fileText, supported);
    const inc = readFactory(factory);
    if (!inc.error) {
      const digestInput = `${fileText}|${stableJson({ origin: inc.origin, versions: inc.versions, souls: Object.fromEntries(Object.keys(inc.souls).map((k) => [k, sha256(String(inc.souls[k]))])) })}`;
      await sha256Async(digestInput, yielder);
    }
  }
}

const validOrigin = (o) => isObj(o) && line(o.url, 2000) && typeof o.commit === "string" && COMMIT.test(o.commit) && Number.isInteger(o.version) && o.version > 0 && !scanSecrets(o.url).length;

// ---- import: plan

function normChoices(c) {
  const out = {};
  if (!isObj(c)) return out;
  for (const key of Object.keys(c).sort()) {
    const v = c[key];
    if (!/^(agent|squad|soul):/.test(key) || !isObj(v)) continue;
    const e = {};
    if (key.startsWith("soul:")) { if (v.action === "skip" || v.action === "overwrite") out[key] = { action: v.action }; continue; } // a soul file: skip a missing one, or replace an existing differing one
    if (CHOICES.includes(v.action)) e.action = v.action;
    if (v.ackEnv === true) e.ackEnv = true;
    if (v.ackSoul === true) e.ackSoul = true;
    if (Object.keys(e).length) out[key] = e;
  }
  return out;
}

const tokenOf = (fileDigest, digest, choices, facts) => sha256(`${fileDigest}|${digest}|${stableJson(choices)}${facts === undefined ? "" : `|${facts}`}`);
const basename = (p) => String(p).slice(String(p).lastIndexOf("/") + 1);

// ctx: { localSouls: {name: hash}, envIds: Set of agent ids that have an env file | {error}, supported: 1 }
// choices: { "agent:<id>"|"squad:<id>": { action: add|skip|keep|copy|overwrite, ackEnv?: true, ackSoul?: true } }
export function plan(cfg, text, ctx = {}, choices = {}) {
  const digest = validCfg(cfg) ? digestOf(cfg) : null;
  const norm = normChoices(choices);
  const fail = (...errors) => ({ rows: [], warnings: [], errors, digest, token: null, fileDigest: null, choices: norm, ok: false });
  if (!validCfg(cfg)) return fail("The destination configuration is not valid");
  const envIds = ctx?.envIds;
  if (!(envIds instanceof Set)) return fail(`Cannot check the agent environment files${isObj(envIds) && envIds.error ? ` (${String(envIds.error).slice(0, 80)})` : ""}`);
  const localSouls = isObj(ctx.localSouls) ? ctx.localSouls : {};
  const file = readFile(text, ctx.supported ?? VERSION);
  if (file.errors) return fail(...file.errors);
  const inc = ctx.factory === undefined ? null : readFactory(ctx.factory);
  if (inc?.error) return fail(inc.error);
  if (inc && !isObj(ctx.localSoulTexts)) return fail("Cannot read the local soul files");
  const localTexts = inc ? ctx.localSoulTexts : {};

  const cfgAgentIds = new Set(cfg.agents.map((a) => a.id));
  const usedAgent = new Set([...cfgAgentIds, ...file.agents.filter((a) => isObj(a) && typeof a.id === "string" && ID.test(a.id)).map((a) => a.id)]);
  const usedSquad = new Set([...cfg.squads.map((s) => s.id), ...file.squads.filter((s) => isObj(s) && typeof s.id === "string" && ID.test(s.id)).map((s) => s.id)]);
  const copyId = (id, used, blockedBy) => {
    for (let n = 2; n < 2 + MAX_COPY_TRIES; n++) {
      const suffix = `-${n}`;
      const cand = id.slice(0, 64 - suffix.length) + suffix;
      if (!used.has(cand) && !blockedBy(cand)) { used.add(cand); return { id: cand, n }; }
    }
    return null;
  };
  const suffixName = (name, n) => `${name.slice(0, LIMIT.name - String(n).length - 1)} ${n}`;

  const rows = [];
  const avail = new Map(); // file agent id -> the id a squad should point at, or null when it will not exist
  const agentRows = new Map(); // file agent id -> its row (a squad lists the clashing ones)
  const addedSouls = new Set(); // souls this plan writes: an agent may keep them
  Object.keys(inc?.souls ?? {}).forEach((name, i) => {
    const text = inc.souls[name];
    const nameSecret = scanSecrets(name);
    const ok = SOUL_KEY.test(name) && !nameSecret.length; // a name that looks like a secret is never a key, an id or a name
    const blocked = [];
    if (!ok) blocked.push(nameSecret.length ? { code: "secret", field: "id", rule: nameSecret[0] } : problem("bad-id", "id"));
    if (typeof text !== "string" || text.trim() === "" || text.length > LIMIT.instructions || text.includes("\0")) blocked.push(problem("bad-field", "text"));
    else for (const rule of scanSecrets(text)) blocked.push({ code: "secret", field: "text", rule });
    const key = ok ? `soul:${name}` : `soul#${i}`;
    const base = { key, kind: "soul", id: ok ? name : "", name: ok ? name : "", warnings: [], pendingAck: [] };
    if (blocked.length) { rows.push({ ...base, name: "", action: "blocked", blocked, item: null }); return; }
    const c = norm[key] ?? {};
    const warnings = [];
    const has = own(localTexts, name) || (name !== "_herd" && own(localSouls, name));
    const mine = own(localTexts, name) ? localTexts[name] : undefined;
    let action = "add";
    if (has) {
      if (mine === text) action = "skip";
      else if (c.action === "overwrite" && mine !== undefined) action = "overwrite"; // only a file whose text is known: the write is guarded by it
      else { action = "keep"; warnings.push({ code: "soul-differs", text: `Your ${name} soul differs from the sender's; yours is kept`, field: "text" }); }
    } else if (c.action === "skip") action = "skip";
    if (action === "add" || action === "overwrite") addedSouls.add(name);
    rows.push({ ...base, action, blocked: [], warnings, item: { name, text }, ...(has ? { existing: { text: mine ?? "", ...(legacyOf(ctx).includes(name) ? { legacy: true } : {}) } } : {}) });
  });

  file.agents.forEach((raw, i) => {
    const { item, problems } = cleanAgent(raw);
    const blocked = [...problems];
    if (item && !problems.length) for (const h of [...agentSecrets(item), ...secretsOf([["soul", item.soul]])]) blocked.push({ code: "secret", ...h }); // the soul name is echoed in the row
    // A secret-shaped id is never echoed: the row is keyed by position.
    if (item?.id && scanSecrets(item.id).length) { blocked.push({ code: "secret", field: "id", rule: scanSecrets(item.id)[0] }); item.id = ""; }
    const shownId = item?.id ?? "";
    const key = shownId ? `agent:${shownId}` : `agent#${i}`;
    const base = { key, kind: "agent", id: shownId, name: item?.name ?? "", warnings: [], pendingAck: [] };
    if (blocked.length) {
      rows.push({ ...base, name: "", action: "blocked", blocked, item: null }); // a blocked row shows no text of the file
      if (shownId) avail.set(shownId, null);
      return;
    }
    const warnings = [];
    const warn = (code, text, field) => warnings.push({ code, text, ...(field ? { field } : {}) });
    const c = norm[key] ?? {};
    // Soul: a name that is not a local soul file is never kept.
    let soulDropped = false;
    if (item.soul) {
      if (SOUL.test(item.soul) && own(localSouls, item.soul)) {
        const local = localSouls[item.soul];
        if (item.soulHash && typeof local === "string" && HASH.test(local) && local !== item.soulHash) warn("soul-differs", `Your ${item.soul} soul differs from the sender's; the agent will use yours`, "soul");
      } else if (addedSouls.has(item.soul)) {
        // the soul text comes with this plan and is written with it
      } else {
        soulDropped = true;
        warn("soul-dropped", `No local soul "${String(item.soul).slice(0, 64)}": the agent imports without a soul and only its instructions apply`, "soul");
        delete item.soul;
      }
    }
    delete item.soulHash;
    const home = expandHome(item.command, ctx.home);
    item.command = home.command;
    if (home.missing) warn("tilde-command", "The command has a ~ path and this machine's home folder is unknown: it stays a literal ~ and will not expand", "command");
    if (item.needsEnv) warn("needs-env", `Re-add ${item.needsEnv} environment variable${item.needsEnv === 1 ? "" : "s"} after the import`);
    if (homePath(item.command)) warn("home-path", "The command has a home folder path", "command");
    if (homePath(item.instructions)) warn("home-path", "The instructions have a home folder path", "instructions");
    if (commandPath(item.command)) warn("local-path", "The command names a local file this file does not carry", "command");
    if (localPath(item.instructions)) warn("local-path", "The instructions name a local file this file does not carry", "instructions");
    const exe = basename(argvMemo(item.command)[0] ?? "");
    if (!HARNESSES.includes(exe)) warn("unknown-harness", `Unknown program "${exe.slice(0, 64)}": it will run on this machine when the agent starts`, "command");

    const existing = cfg.agents.find((a) => a.id === item.id);
    let action, newId, version, envNames, hasEnv;
    if (!existing) {
      action = c.action === "skip" ? "skip" : "add";
      if (action === "add" && envIds.has(item.id)) {
        rows.push({ ...base, name: "", action: "blocked", blocked: [{ code: "env-orphan", text: "An environment file already exists for this id; remove it or pick another id" }], warnings, item: null });
        avail.set(item.id, null);
        return;
      }
    } else {
      // A factory has no Extra instructions: they are not compared, and a local one is never touched.
      const same = existing.name === item.name && (existing.soul ?? undefined) === item.soul && existing.command === item.command && (existing.coordinator === true) === (item.coordinator === true) && (inc || (existing.instructions ?? "") === item.instructions);
      if (same) action = "skip";
      else {
        action = ["copy", "overwrite", "keep"].includes(c.action) ? c.action : "keep";
        if (existing.command !== item.command) warn("command-changed", "The command of an existing agent changes", "command");
        if (!inc && (existing.instructions ?? "") !== item.instructions) warn("instructions-changed", "The instructions of an existing agent change", "instructions");
        if ((existing.coordinator === true) !== (item.coordinator === true))
          warn("coordinator-changed", item.coordinator === true ? "The import marks this agent as Main coordinator" : "This agent loses its Main coordinator mark", "coordinator");
      }
    }
    if (action === "add" || action === "copy") {
      const other = cfg.agents.find((a) => a.id !== item.id && String(a.name).toLowerCase() === item.name.toLowerCase());
      if (other) warn("name-clash", `Another agent (${shown(other.id)}) has the same name`);
    }
    const out = { ...item };
    if (inc && action === "overwrite") out.instructions = existing.instructions ?? "";
    if (inc && WRITES.includes(action)) out.origin = { ...inc.origin, version: inc.versions.agent[item.id] ?? 1 };
    if (action === "copy") {
      const got = copyId(item.id, usedAgent, (cand) => envIds.has(cand));
      if (!got) {
        rows.push({ ...base, name: "", action: "blocked", blocked: [{ code: "no-free-id", text: "No free copy id" }], warnings, item: null });
        avail.set(item.id, null);
        return;
      }
      newId = got.id;
      out.id = newId;
      out.name = suffixName(item.name, got.n);
    }
    if (action === "overwrite") {
      version = (Number.isInteger(existing.version) ? existing.version : 0) + 1;
      envNames = envNamesOf(existing.envLog);
      hasEnv = envIds.has(item.id);
    }
    const pendingAck = [];
    if (WRITES.includes(action) && soulDropped && c.ackSoul !== true) pendingAck.push("soul");
    if (action === "overwrite" && hasEnv && c.ackEnv !== true) pendingAck.push("env");
    avail.set(item.id, action === "skip" && !existing ? null
      : action === "add" ? (pendingAck.length ? null : item.id)
      : action === "copy" ? (pendingAck.length ? null : newId)
      : item.id);
    const agentRow = {
      ...base, action, blocked: [], warnings, pendingAck, item: out,
      ...(newId ? { newId } : {}), ...(version ? { version, envNames, hasEnv } : {}),
      ...(existing ? { existing: { name: existing.name, soul: existing.soul, command: existing.command, instructions: existing.instructions ?? "", ...(existing.coordinator === true ? { coordinator: true } : {}), version: existing.version } } : {}),
    };
    rows.push(agentRow);
    agentRows.set(item.id, agentRow);
  });

  // Coordinator designation visibility, computed against the plan's PROJECTED final marks so the warning never lies
  // about the apply: only rows that write (add/copy/overwrite, not held for an acknowledgement) contribute, and an
  // overwrite first removes the mark of the agent it replaces — so keep rows say nothing and a transfer (one row
  // unmarking the old coordinator, another marking the new) is not called a second. Add/copy rows have no existing
  // row to diff, so their own designation move gets a visibility warning when no second results.
  const final = new Set(cfg.agents.filter((a) => a.coordinator === true).map((a) => a.id));
  const writing = rows.filter((r) => r.kind === "agent" && r.item && WRITES.includes(r.action) && !(r.pendingAck ?? []).length);
  for (const r of writing) {
    if (r.action === "overwrite") final.delete(r.item.id);
    if (r.item.coordinator === true) final.add(r.item.id);
  }
  for (const r of writing) {
    if (r.item.coordinator !== true) continue;
    if (final.size > 1) r.warnings.push({ code: "coordinator-second", text: "A second Main coordinator would be marked: the apply refuses the import while another agent is marked", field: "coordinator" });
    else if (r.action === "add" || r.action === "copy") r.warnings.push({ code: "coordinator-adds", text: "This agent imports as the Main coordinator", field: "coordinator" });
  }

  file.squads.forEach((raw, i) => {
    const { item, problems } = cleanSquad(raw);
    const blocked = [...problems];
    if (item && !problems.length) for (const h of squadSecrets(item)) blocked.push({ code: "secret", ...h });
    if (item?.id && scanSecrets(item.id).length) { blocked.push({ code: "secret", field: "id", rule: scanSecrets(item.id)[0] }); item.id = ""; }
    const key = item?.id ? `squad:${item.id}` : `squad#${i}`;
    const base = { key, kind: "squad", id: item?.id ?? "", name: item?.name ?? "", warnings: [], pendingAck: [] };
    // The agents of this squad that clash with a local one: the squad will use the LOCAL command, so the plan shows it.
    const clashes = [];
    if (!blocked.length) {
      for (const ref of new Set([item.leader, ...item.members.map((m) => m.agent)])) {
        const r = agentRows.get(ref);
        if (r?.action === "keep" && r.existing && r.item) clashes.push({ agent: ref, localCommand: r.existing.command, incomingCommand: r.item.command });
      }
    }
    // A factory squad that is not written (a new one left out, an existing one not overwritten) does not need its agents: the references stay as they are
    // and nothing blocks. A JSON import keeps its rule: every squad must resolve.
    const untaken = Boolean(inc) && !blocked.length && (cfg.squads.some((s) => s.id === item.id) ? norm[key]?.action !== "overwrite" : norm[key]?.action === "skip");
    if (!blocked.length) {
      const resolve = (id) => {
        const hit = avail.has(id) ? avail.get(id) : cfgAgentIds.has(id) ? id : undefined;
        if (hit) return hit;
        if (!untaken) blocked.push({ code: hit === null ? "ref-unavailable" : "ref-missing", ref: scanSecrets(id).length ? "" : id });
        return id;
      };
      item.leader = resolve(item.leader);
      item.members = item.members.map((m) => ({ agent: resolve(m.agent), role: m.role }));
    }
    if (blocked.length) { rows.push({ ...base, name: "", action: "blocked", blocked, item: null }); return; }
    const c = norm[key] ?? {};
    const existing = cfg.squads.find((s) => s.id === item.id);
    let action, newId, version;
    if (!existing) action = c.action === "skip" ? "skip" : "add";
    else if (existing.name === item.name && existing.leader === item.leader && stableJson(existing.members) === stableJson(item.members)) action = "skip";
    else action = ["copy", "overwrite", "keep"].includes(c.action) ? c.action : "keep";
    const out = { ...item };
    if (inc && WRITES.includes(action)) out.origin = { ...inc.origin, version: inc.versions.squad[item.id] ?? 1 };
    if (action === "copy") {
      const got = copyId(item.id, usedSquad, () => false);
      if (!got) { rows.push({ ...base, name: "", action: "blocked", blocked: [{ code: "no-free-id", text: "No free copy id" }], item: null }); return; }
      newId = got.id;
      out.id = newId;
      out.name = suffixName(item.name, got.n);
    }
    if (action === "overwrite") version = (Number.isInteger(existing.version) ? existing.version : 0) + 1;
    rows.push({ ...base, action, blocked: [], item: out, ...(newId ? { newId } : {}), ...(version ? { version } : {}), ...(clashes.length ? { clashes } : {}) });
  });

  // A factory confirm binds the source (url, commit, item versions, every soul text) and the local soul facts as well as the file.
  const facts = inc ? factsOf(ctx) : undefined;
  const fileDigest = sha256(inc ? `${text}|${stableJson({ origin: inc.origin, versions: inc.versions, souls: Object.fromEntries(Object.keys(inc.souls).map((k) => [k, sha256(String(inc.souls[k]))])) })}` : text);
  const result = {
    rows, errors: [], digest, fileDigest, choices: norm, ok: true, token: tokenOf(fileDigest, digest, norm, facts),
    ...(inc ? { facts } : {}),
    warnings: rows.flatMap((r) => r.warnings.map((w) => ({ row: r.key, ...w }))),
  };
  // The bound file travels with the plan in memory only: not enumerable, so it never reaches JSON, a log or a preview.
  // apply recomputes the authoritative plan from it. A plan that was serialized hands the text back through ctx.fileText.
  Object.defineProperty(result, "fileText", { value: text, enumerable: false });
  if (inc) Object.defineProperty(result, "factory", { value: ctx.factory, enumerable: false });
  return result;
}

// ---- apply

// Final check, the same as saveSquad: unique ids, an id the env contract accepts for everything written, no dangling refs.
function finalProblem(agents, squads, writtenAgents, writtenSquads) {
  const ids = new Set();
  for (const a of agents) { if (ids.has(a.id)) return `Two agents share the id ${shown(a.id)}`; ids.add(a.id); }
  if (agents.some((a) => a.coordinator !== undefined && typeof a.coordinator !== "boolean")) return "Main coordinator markers must be true or false";
  if (agents.filter((a) => a.coordinator === true).length > 1) return "More than one agent is marked Main coordinator";
  const sids = new Set();
  for (const s of squads) { if (sids.has(s.id)) return `Two squads share the id ${shown(s.id)}`; sids.add(s.id); }
  for (const id of [...writtenAgents, ...writtenSquads]) if (!ID.test(id)) return `Bad id ${shown(String(id).slice(0, 20))}`;
  for (const s of squads) if (!ids.has(s.leader) || s.members.some((m) => !ids.has(m.agent))) return `Squad ${shown(s.name)} names a missing agent`;
  return null;
}

export function apply(cfg, p, ctx = {}) {
  if (!isObj(p) || !Array.isArray(p.rows) || (p.errors && p.errors.length) || typeof p.token !== "string" || !isObj(p.choices)) return { error: "No plan to apply" };
  if (!validCfg(cfg)) return { error: "The destination configuration is not valid" };
  if (p.token !== tokenOf(p.fileDigest, p.digest, p.choices, p.facts)) return { error: "The plan does not match its token" };
  if (digestOf(cfg) !== p.digest) return { stale: true };
  if (p.facts !== undefined && factsOf(ctx) !== p.facts) return { stale: true }; // a local soul changed since the preview
  const envIds = ctx?.envIds;
  if (!(envIds instanceof Set)) return { error: "Cannot check the agent environment files" };

  let agents = cfg.agents.slice();
  let squads = cfg.squads.slice();
  const applied = [], held = [], writtenAgents = [], writtenSquads = [], souls = [];
  for (const r of p.rows) {
    if (!isObj(r) || !ACTIONS.includes(r.action) || !["agent", "squad", "soul"].includes(r.kind)) return { error: "The plan has a row it cannot read" };
    if (!WRITES.includes(r.action)) continue;
    if (!isObj(r.item) || !Array.isArray(r.pendingAck)) return { error: "The plan has a row it cannot read" };
    if (r.pendingAck.length) { held.push(r.key); continue; }
    const it = r.item;
    if (r.kind === "soul") {
      // A soul is added when its file is missing now, or replaced when it still holds exactly the text that was previewed.
      if (!["add", "overwrite"].includes(r.action) || !SOUL_KEY.test(String(it.name)) || scanSecrets(String(it.name)).length || typeof it.text !== "string" || !it.text.trim() || scanSecrets(it.text).length) return { error: "The plan has a soul it cannot write" };
      if (!isObj(ctx.localSoulTexts)) return { stale: true };
      if (r.action === "add") {
        if (own(ctx.localSoulTexts, it.name)) return { stale: true };
        souls.push({ name: it.name, text: it.text });
      } else {
        const expected = r.existing?.text;
        if (typeof expected !== "string" || !own(ctx.localSoulTexts, it.name) || ctx.localSoulTexts[it.name] !== expected) return { stale: true };
        souls.push({ name: it.name, text: it.text, replace: true, expected, ...(r.existing?.legacy === true ? { legacy: true } : {}) });
      }
      applied.push({ key: r.key, action: r.action, id: it.name });
      continue;
    }
    if (it.origin !== undefined && !validOrigin(it.origin)) return { error: "The plan has a source it cannot read" };
    if (r.kind === "agent") {
      const { problems } = cleanAgent(it);
      if (problems.length || agentSecrets(it).length) return { error: `Agent ${shown(String(it.id).slice(0, 64))} is not valid` };
      if (it.soul && isObj(ctx.localSouls) && !(SOUL.test(it.soul) && own(ctx.localSouls, it.soul)) && !souls.some((x) => x.name === it.soul)) return { stale: true };
      const existing = agents.find((a) => a.id === it.id);
      const base = { id: it.id, name: it.name, ...(it.soul ? { soul: it.soul } : {}), command: it.command, instructions: it.instructions, ...(it.coordinator === true ? { coordinator: true } : {}), ...(it.origin ? { origin: it.origin } : {}) };
      if (r.action === "overwrite") {
        if (!existing) return { error: `No agent ${shown(it.id)} to overwrite` };
        if (envIds.has(it.id) && p.choices[r.key]?.ackEnv !== true) return { error: `Agent ${shown(it.id)} has an environment: acknowledge the overwrite` };
        const next = { ...base, ...(Array.isArray(existing.envLog) ? { envLog: existing.envLog } : {}), version: (Number.isInteger(existing.version) ? existing.version : 0) + 1 };
        agents = agents.map((a) => (a.id === it.id ? next : a));
      } else {
        if (existing) return { error: `An agent ${shown(it.id)} exists` };
        if (envIds.has(it.id)) return { error: `An environment file already exists for ${shown(it.id)}` };
        agents.push({ ...base, version: 1 });
      }
      writtenAgents.push(it.id);
    } else {
      const { problems } = cleanSquad(it);
      if (problems.length || squadSecrets(it).length) return { error: `Squad ${shown(String(it.id).slice(0, 64))} is not valid` };
      const existing = squads.find((s) => s.id === it.id);
      const base = { id: it.id, name: it.name, leader: it.leader, members: it.members.map((m) => ({ agent: m.agent, role: m.role })), ...(it.origin ? { origin: it.origin } : {}) };
      if (r.action === "overwrite") {
        if (!existing) return { error: `No squad ${shown(it.id)} to overwrite` };
        squads = squads.map((s) => (s.id === it.id ? { ...base, version: (Number.isInteger(existing.version) ? existing.version : 0) + 1 } : s));
      } else {
        if (existing) return { error: `A squad ${shown(it.id)} exists` };
        squads.push({ ...base, version: 1 });
      }
      writtenSquads.push(it.id);
    }
    applied.push({ key: r.key, action: r.action, id: it.id });
  }
  const bad = finalProblem(agents, squads, writtenAgents, writtenSquads);
  if (bad) return { error: bad };
  // Never trust the plan object: rebuild the plan from the bound file, the current config, the current facts and the
  // reviewed choices, and apply only if the rows we just acted on are exactly those.
  // A source supplied at confirm that is not the bound one is a source change: stale, never rebuilt from the old in-memory source.
  if (p.factory !== undefined && ctx.factory !== undefined && !sameJson(p.factory, ctx.factory)) return { stale: true };
  const factory = p.factory ?? ctx.factory;
  const fileText = factory !== undefined ? factoryFile(factory) : typeof p.fileText === "string" ? p.fileText : ctx.fileText;
  if (typeof fileText !== "string") return { error: "The plan has no file bound to it" };
  if (p.facts !== undefined && factory === undefined) return { error: "The plan has no factory bound to it" };
  const auth = plan(cfg, fileText, factory !== undefined ? { ...ctx, factory } : ctx, p.choices);
  if (!auth.ok || auth.token !== p.token || !sameJson(auth.rows, p.rows)) return { error: "The plan does not match the file, the configuration and the choices it was made from" };
  return { config: { ...cfg, agents, squads }, applied, held, souls };
}

// ---- shared by the inbox consumer and the headless export script (T-MWJHXZ6Q72Q)

// The hash an export carries and an import compares: the soul file and the shared rules file, as installed.
// Pair memoization avoids rebuilding a large soul+herd concatenation on every confirm round just to look up the content cache.
const SOUL_PAIR_LIMIT = 512;
const soulPairCache = new Map();
const rememberSoulHash = (soulText, herdText, out) => {
  let inner = soulPairCache.get(soulText);
  if (!inner) {
    inner = new Map();
    soulPairCache.delete(soulText);
    soulPairCache.set(soulText, inner);
    while (soulPairCache.size > SOUL_PAIR_LIMIT) soulPairCache.delete(soulPairCache.keys().next().value);
  }
  if (!inner.has(herdText) && inner.size >= 4) inner.delete(inner.keys().next().value);
  inner.set(herdText, out);
  return out;
};
const soulPairHit = (soulText, herdText) => soulPairCache.get(soulText)?.get(herdText);
export function soulHash(soulText, herdText) {
  const hit = soulPairHit(soulText, herdText);
  if (hit !== undefined) return hit;
  return rememberSoulHash(soulText, herdText, sha256Input(`${soulText}\n${herdText}`, false));
}
export async function soulHashAsync(soulText, herdText, yielder) {
  const hit = soulPairHit(soulText, herdText);
  if (hit !== undefined) return hit;
  return rememberSoulHash(soulText, herdText, await sha256InputAsync(`${soulText}\n${herdText}`, yielder, false));
}

// The text of an export result: { error } (one string, lines joined) or { header: [lines], file }. Names the rule, never a value.
export function exportSummary(r) {
  if (r.error) return { error: `error: ${r.error}` };
  if (r.blocked) return { error: ["error: export blocked by the secret scan (edit the agent, then export again):", ...r.blocked.map((b) => `  ${shown(b.id)} · ${b.field} · ${b.rule}`)].join("\n") };
  return { header: [`ok: exported ${r.agents} agent${r.agents === 1 ? "" : "s"}, ${r.squads} squad${r.squads === 1 ? "" : "s"}`, ...r.warnings.map((w) => `warning: ${shown(w.id)} · ${w.field} · ${w.rule}`)], file: r.file };
}
