// Canonical copy lives in mods/_lib. Fetch, cache and stale handling of a remote factory folder (scope 5.1 to 5.3, R3 to R6, R10 to R12).
// No node imports: git runs through the injected exec (the host's exec: a command and an argv array, never a shell) and files through the injected fs.
// Check = ls-remote for the commit; fetch only when it differs. A fetch is a shallow, blobless fetch into a private staging repo; the tree is
// validated from `ls-tree` BEFORE any blob is read; only schema files are read (`cat-file`, never a checkout, so no hook, filter or symlink acts).
// A failure keeps the last good copy and marks it stale. Private repos: the person's own credential helper answers a 401 (owner decision);
// nothing here reads, stores, prints or forwards a token, and git never prompts.
// Review 1: the host address is classified before every network call and pinned (R3); bytes are bounded while they flow (ulimit + head); a
// deadline fences every later exec and write; an ambiguous link is resolved against the remote and never picked; the public path stays isolated
// and the credential helper is used only after a 401/403 (see the narrow real-HOME exception below).
import { utf8Bytes } from "./runs.js";
import { sha256 } from "./herd-export.js";
import { LIMITS as FACTORY_LIMITS, parseFactory } from "./factory.js";

export const LIMITS = { ...FACTORY_LIMITS, timeoutMs: 30000, minRefreshMs: 5 * 60 * 1000 };

const HOSTS = ["github.com", "gitlab.com"];
const PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const BRANCH_PART = /^[A-Za-z0-9][A-Za-z0-9._+@=,~-]*$/;
const OID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const SCHEMA_PATH = /^(factory\.md|agents\/[^/]+\.md|squads\/[^/]+\.md)$/;
const REGULAR = new Set(["100644", "100755"]);

// The whole environment git sees. A fixed list: nothing is passed through (no token variable, askpass, ssh agent or proxy).
// HOME is the real home only so a credential helper can find its own store; GIT_CONFIG_GLOBAL=/dev/null keeps every global git config unread.
export function gitEnv({ home, path }) {
  return { HOME: home, PATH: path, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
}

const MESSAGES = {
  timeout: "The factory did not answer in 30 seconds.",
  "blocked-address": "The factory host resolved to an address that is not allowed (private, loopback, link-local or reserved).",
  ambiguous: "That link can mean more than one repository, branch or folder. Choose one.",
  dns: "The factory host could not be reached (offline or DNS).",
  auth: (host) => `${host} asked for a sign-in. Drover uses your Git credential helper and never asks for a password: set one up for ${host} (for example "gh auth setup-git"), then Refresh.`,
  notfound: "The repository or branch was not found. For a private repository, check that your Git credential helper is signed in.",
  ratelimit: "The host is rate limiting requests. Try again later.",
  failed: "The factory could not be fetched.",
  invalid: "The factory files are not valid.",
  limit: "The factory is larger than the limits (2 MiB, 300 files, 1 MiB a file).",
  unsafe: "The factory has a path or file type that is not allowed.",
  refused: "That factory link is not accepted.",
};
const messageFor = (code, host) => { const m = MESSAGES[code] ?? MESSAGES.failed; return typeof m === "function" ? m(host) : m; };

// Maps a git result to a code. Never returns or logs the raw stderr: it can hold a url with a user name or a token.
export function classifyFailure(r, host = "the host") {
  const s = String(r?.stderr ?? "");
  let error = "failed";
  if (r?.timedOut) error = "timeout";
  else if (/Could not resolve host|Temporary failure in name resolution|Network is unreachable|Could not connect|Connection (timed out|refused)/i.test(s)) error = "dns";
  else if (/\b429\b|rate limit/i.test(s)) error = "ratelimit";
  else if (/could not read (Username|Password)|Authentication failed|terminal prompts (are )?disabled|returned error: (401|403)|\b40[13]\b|Permission denied/i.test(s)) error = "auth";
  else if (/not found|returned error: 404|\b404\b/i.test(s)) error = "notfound";
  return { error, message: messageFor(error, host) };
}


// ---- R3: address boundary. Parsed by hand (a mod has no net library). Anything that does not parse is blocked.

const v4 = (ip) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  return o.every((n) => n <= 255) && m.slice(1).every((t) => t === "0" || !t.startsWith("0")) ? o : null;
};
const blockedV4 = (o) => {
  const [a, b, c] = o;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && c <= 2) || (a === 192 && b === 88 && c === 99) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
};
function v6(ip) {
  if (!/^[0-9a-fA-F:.]+$/.test(ip) || ip.includes(":::")) return null;
  let tail = null;
  let s = ip;
  const dot = s.lastIndexOf(":");
  if (s.includes(".")) { tail = v4(s.slice(dot + 1)); if (!tail) return null; s = `${s.slice(0, dot + 1)}${((tail[0] << 8) | tail[1]).toString(16)}:${((tail[2] << 8) | tail[3]).toString(16)}`; }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const part = (t) => (t === "" ? [] : t.split(":"));
  const l = part(halves[0]);
  const r = halves.length === 2 ? part(halves[1]) : [];
  if (halves.length === 1 && l.length !== 8) return null;
  if (halves.length === 2 && l.length + r.length > 7) return null;
  const groups = halves.length === 1 ? l : [...l, ...Array(8 - l.length - r.length).fill("0"), ...r];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}
export function blockedAddress(ip) {
  if (typeof ip !== "string") return true;
  const a = v4(ip);
  if (a) return blockedV4(a);
  const g = v6(ip);
  if (!g) return true;
  const embedded = (x, y) => [x >> 8, x & 255, y >> 8, y & 255];
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return blockedV4(embedded(g[6], g[7])); // ::ffff:a.b.c.d is that v4 address
  // An allow-list: only global unicast (2000::/3), minus the special-purpose registry. Everything else (::/0 space, 100::/64, 64:ff9b::/96, fc00::/7,
  // fe80::/10, ff00::/8 and every unallocated block) is refused by default.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2001 && g[1] < 0x200) return true; // 2001::/23: IETF protocol assignments (teredo, benchmarking, ORCHID, AMT, AS112...)
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x3fff && (g[1] & 0xf000) === 0) return true; // 3fff::/20 documentation
  if (g[0] === 0x2002) return blockedV4(embedded(g[1], g[2])); // 6to4 is as public as the v4 address inside it
  return false;
}

// ---- the person's credential helper chain for a validated https url, in git's own order (config order, an empty value resets, url-scoped entries
// apply when scheme, host, port, user and path prefix match). `lines` are `git config --get-regexp "^credential\..*helper$"` output, system first.
const parseUrlPattern = (t) => { const m = /^([a-z][a-z0-9+.-]*):\/\/(?:([^@/]*)@)?([^/:]+)(?::(\d+))?(\/.*)?$/i.exec(t); return m ? { scheme: m[1].toLowerCase(), user: m[2] ?? "", host: m[3].toLowerCase(), port: m[4] ?? "", path: (m[5] ?? "").replace(/\/+$/, "") } : null; };
const hostMatches = (pat, host) => (pat.includes("*") ? new RegExp(`^${pat.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^.]*")}$`).test(host) : pat === host);
const DEFAULT_PORT = { https: "443", http: "80" }; // git matches an omitted port as the scheme default
const scopeMatches = (pattern, url) => {
  const p = parseUrlPattern(pattern);
  const u = parseUrlPattern(url);
  if (!p || !u || p.scheme !== u.scheme || !hostMatches(p.host, u.host) || (p.port || DEFAULT_PORT[p.scheme] || "") !== (u.port || DEFAULT_PORT[u.scheme] || "") || (p.user !== "" && p.user !== u.user)) return false;
  return p.path === "" || u.path === p.path || u.path.startsWith(`${p.path}/`);
};
export function helperChain(lines, url) {
  const out = [];
  for (const line of Array.isArray(lines) ? lines : []) {
    const i = String(line).indexOf(" ");
    const key = i === -1 ? String(line) : String(line).slice(0, i);
    const value = i === -1 ? "" : String(line).slice(i + 1);
    const scoped = /^credential\.(.+)\.helper$/i.exec(key);
    if (!scoped && !/^credential\.helper$/i.test(key)) continue;
    if (scoped && !scopeMatches(scoped[1], url)) continue;
    if (value.trim() === "") out.length = 0; else out.push(value);
  }
  return out;
}

class Fail extends Error { constructor(error) { super(error); this.error = error; } }

// ---- inputs: nothing reaches git unless it passes here (R3, R4)

function remoteOf(p) {
  if (!p || typeof p !== "object") throw new Fail("refused");
  const { host, repo, branch = null, folder = "" } = p;
  if (!HOSTS.includes(host)) throw new Fail("refused");
  if (typeof repo !== "string") throw new Fail("refused");
  const segs = repo.split("/");
  if (segs.length < 2 || segs.some((s) => !PART.test(s) || s.endsWith(".lock") || s === ".git" || s.includes(".."))) throw new Fail("refused");
  if (branch !== null) {
    if (typeof branch !== "string" || branch === "" || branch.includes("..") || branch.endsWith(".lock") || branch.endsWith("/") || branch.endsWith(".")) throw new Fail("refused");
    if (branch.split("/").some((s) => !BRANCH_PART.test(s))) throw new Fail("refused");
  }
  if (typeof folder !== "string") throw new Fail("refused");
  if (folder !== "" && folder.split("/").some((s) => !PART.test(s) || s.toLowerCase() === ".git" || s.includes(".."))) throw new Fail("refused");
  return { host, repo, branch, folder, url: `https://${host}/${repo}` };
}

const candidatesOf = (p) => (p && p.ambiguous === true && Array.isArray(p.candidates) ? p.candidates.map((c) => ({ host: p.host, ambiguous: false, ...c })) : [p]);
const keyOf = (r) => [r.host, ...r.repo.split("/"), r.branch === null ? "_default" : r.branch, sha256(r.folder).slice(0, 8)].join("/");

// One lock chain per cache entry, shared by every instance in the process: the last step of a run (check the order, then write) never interleaves.
const locks = new Map();
const locked = (key, fn) => {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return next;
};

// ---- tree checks (R5, R6). `rows` come from ls-tree -r -z: "<mode> <type> <oid>\t<path>".

function parseTree(out, folder) {
  const prefix = folder === "" ? "" : `${folder}/`;
  const rows = [];
  for (const rec of String(out).split("\0")) {
    if (rec === "") continue;
    const m = /^(\d{6}) (\w+) ([0-9a-f]+)\t([\s\S]+)$/.exec(rec);
    if (!m) throw new Fail("unsafe");
    rows.push({ mode: m[1], type: m[2], oid: m[3], path: m[4], prefix });
  }
  return rows;
}

const badPath = (p) => {
  if (/[\u0000-\u001f\u007f\\%]/.test(p) || p.startsWith("/")) return true;
  const parts = p.split("/");
  return parts.length > LIMITS.depth || parts.some((s) => s === "" || s === "." || s === ".." || s.toLowerCase() === ".git");
};

function checkTree(rows, folder) {
  if (rows.length > LIMITS.entries) throw new Fail("limit");
  const seen = new Set();
  const picked = [];
  for (const r of rows) {
    if (!r.path.startsWith(r.prefix) || badPath(r.path)) throw new Fail("unsafe");
    const rel = r.path.slice(r.prefix.length);
    if (rel === "" || badPath(rel)) throw new Fail("unsafe");
    if (r.type !== "blob" || !REGULAR.has(r.mode) || !OID.test(r.oid)) throw new Fail("unsafe"); // symlink, gitlink, odd mode: refuse the whole fetch
    const lc = rel.toLowerCase();
    if (seen.has(lc)) throw new Fail("unsafe"); // duplicate or case-folding collision
    seen.add(lc);
    if (SCHEMA_PATH.test(rel)) picked.push({ rel, oid: r.oid });
  }
  void folder;
  return picked;
}


// Two scripts, constant text, never built from input; every value reaches them as argv ($1 file-size blocks, $2 CPU seconds, $3 address space KiB).
// `head -c` ends a blob read at the cap (git then dies of SIGPIPE). Each limit is tried and silently skipped when the OS refuses it: macOS refuses
// `ulimit -v` (EINVAL) and honours -f and -t, so there the address-space cap is simply absent and git still runs; Linux honours all three.
// EXACT REMAINING EXPOSURE (accepted, a mod cannot stream git's pack download): pack acquisition is bounded per FILE by `ulimit -f` (8 MiB in 512-byte
// blocks; 16 MiB where a shell counts 1 KiB blocks), per process by the CPU limit and (Linux) the address-space limit, and per refresh by the one 30 s
// deadline; transfer/fetch.unpackLimit=1 keeps a fetch to one pack plus its index. After the fetch and after every blob read the staging repository is
// measured (bytes and entries) and refused over the cap, but that check runs between git calls: it is NOT a strict aggregate during a transfer, so a
// hostile server can write up to the per-file limit per call, at most 300 calls, until the deadline or a cap check stops the run.
const LIMIT_SETUP = "ulimit -f \"$1\" 2>/dev/null; ulimit -t \"$2\" 2>/dev/null; ulimit -v \"$3\" 2>/dev/null; shift 3";
const RUN_LIMITED = `${LIMIT_SETUP}; exec "$@"`;
const RUN_CAPPED = `${LIMIT_SETUP}; "$@" | head -c "$0"`;

export function createFactoryFetch(deps) {
  const { exec, fs, cacheRoot, home = "", helpers = [], helpersFor, testSeam, timer, resolve } = deps;
  const lim = { fileBlocks: 16384, cpuSeconds: 60, vmKb: 2097152, stagingBytes: 8 * 1024 * 1024, stagingEntries: 2000, ...deps.limits };
  const now = deps.now ?? (() => Date.now());
  const pathEnv = deps.path ?? "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin";
  const inflight = new Map();
  const background = new Set();
  let ids = 0;
  const newId = () => `${now()}-${ids++}-${Math.random().toString(36).slice(2, 8)}`;
  const emptyHome = `${cacheRoot}/.home`;
  const cleanHelpers = (hs) => (Array.isArray(hs) ? hs : []).filter((h) => typeof h === "string" && h.length > 0 && h.length <= 500 && !/[\n\r\0]/.test(h));
  // Looked up per auth retry (never cached): the person may have set a helper up since the last failure.
  const helpersOf = async (url) => { try { return cleanHelpers(helpersFor ? await helpersFor(url) : helpers); } catch { return []; } };

  const dirOf = (remote) => `${cacheRoot}/${keyOf(remote)}`;
  const readMeta = async (dir, fsx = fs) => { try { const m = JSON.parse(await fsx.readFile(`${dir}/meta.json`, "utf8")); return m && typeof m === "object" ? m : null; } catch { return null; } };
  const readFiles = async (dir, fsx = fs) => {
    const out = {};
    const walk = async (rel) => {
      for (const e of await fsx.readdir(`${dir}/files${rel}`, { withFileTypes: true })) {
        const r = `${rel}/${e.name}`;
        if (e.isDirectory()) await walk(r); else if (e.isFile()) out[r.slice(1)] = await fsx.readFile(`${dir}/files${r}`, "utf8");
      }
    };
    try { await walk(""); } catch { return null; }
    return out;
  };

  // A fence for one run. Once `dead` (deadline), no exec starts and no file is written; an operation already in flight may still return,
  // but its continuation hits the fence at the next step. `active` is what a cleanup waits for.
  const newRun = () => ({ dead: false, active: new Set(), auth: false, authHelpers: [] });
  const alive = (ctl) => { if (ctl.dead) throw new Fail("timeout"); };
  const track = async (ctl, p) => { ctl.active.add(p); try { return await p; } finally { ctl.active.delete(p); alive(ctl); } };
  // Every filesystem await of a run goes through here: it is refused once the deadline passed, tracked while in flight, and fenced again when it returns.
  const fenced = (ctl) => {
    const keys = ["readFile", "readdir", "mkdir", "writeFile", "rename", "rm", "lstat"];
    if (typeof fs.measure === "function") keys.push("measure"); // optional bounded measurement of a whole tree (the runtime bridge); fs doubles without it use the walker below
    return Object.fromEntries(keys.map((k) => [k, (...a) => { alive(ctl); return track(ctl, Promise.resolve(fs[k](...a))); }]));
  };

  // R3: resolve the pinned host now, refuse any blocked address, and give git the vetted address (curl's resolve override), so the connection
  // goes where this check looked. The window between this lookup and the connection is closed by that override; what remains is an
  // address-literal in a redirect (redirects are off) or a host that git resolves by another route (not used: the override is on every call).
  const pinFor = async (ctl, host) => {
    if (testSeam) return null;
    alive(ctl);
    let addrs;
    try { addrs = typeof resolve === "function" ? await track(ctl, Promise.resolve(resolve(host))) : []; } catch (e) { if (e instanceof Fail) throw e; addrs = []; }
    if (!Array.isArray(addrs) || addrs.length === 0) throw new Fail("dns");
    if (addrs.some((a) => blockedAddress(a))) throw new Fail("blocked-address");
    const ip = addrs[0];
    return `http.curloptResolve=${host}:443:${ip.includes(":") ? `[${ip}]` : ip}`;
  };

  const config = (pin, hs) => [
    "protocol.allow=never", "protocol.https.allow=always", ...(testSeam ? ["protocol.file.allow=always"] : []), ...(testSeam?.allowHttp ? ["protocol.http.allow=always"] : []),
    "http.followRedirects=false", "core.hooksPath=/dev/null", "core.fsmonitor=false", "core.attributesFile=/dev/null", "core.symlinks=false",
    "submodule.recurse=false", "transfer.fsckObjects=true", "transfer.unpackLimit=1", "fetch.unpackLimit=1", "gc.auto=0", "maintenance.auto=false", // no background repack of the staging repo: it would rewrite files under the size check and outlive the run

    ...(pin ? [pin] : []), "credential.helper=", ...hs.map((h) => `credential.helper=${h}`),
  ].flatMap((c) => ["-c", c]);

  // One git call. HOME is an empty folder unless this run has been challenged (401/403) AND the person has a helper; only then the real HOME,
  // which the helper needs for its own store. This real-HOME retry is a Trail Boss decision, pending owner confirmation (the owner only accepted the existing credential helper): nothing else changes (global config stays off).
  const gitCall = async (ctl, cwd, args, { pin = null, net = false, cap = 0 } = {}) => {
    alive(ctl);
    const authed = net && ctl.auth;
    const env = { HOME: authed ? home : emptyHome, PATH: pathEnv, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
    const kv = Object.entries(env).map(([k, v]) => `${k}=${v}`);
    const git = ["git", ...config(net ? pin : null, authed ? ctl.authHelpers : []), ...args];
    const limits = [String(lim.fileBlocks), String(lim.cpuSeconds), String(lim.vmKb)];
    const argv = cap ? ["-i", ...kv, "sh", "-c", RUN_CAPPED, String(cap), ...limits, ...git] : ["-i", ...kv, "sh", "-c", RUN_LIMITED, "sh", ...limits, ...git];
    let r;
    try { r = await track(ctl, Promise.resolve(exec("env", argv, { cwd, timeout: LIMITS.timeoutMs }))); }
    catch (e) { if (e instanceof Fail) throw e; r = { code: 1, stdout: "", stderr: "" }; }
    return r;
  };
  // A network call: public first; on 401/403 and a configured helper, one retry with the helper.
  const netCall = async (ctl, remote, cwd, args, opts = {}) => {
    const pin = opts.pin ?? (await pinFor(ctl, remote.host));
    const run1 = () => gitCall(ctl, cwd, args, { ...opts, pin, net: true });
    let r = await run1();
    const failed = r.code !== 0 || (opts.cap && String(r.stderr).trim() !== "");
    if (failed && !ctl.auth && classifyFailure(r).error === "auth") {
      const hs = await helpersOf(remote.url);
      alive(ctl);
      if (hs.length) { ctl.auth = true; ctl.authHelpers = hs; r = await run1(); }
    }
    return { r, pin };
  };
  const fail = (r, host) => { const c = classifyFailure(r, host); throw new Fail(c.error); };
  const lsRemote = async (ctl, remote, target, cwd) => {
    const { r, pin } = await netCall(ctl, remote, cwd, ["ls-remote", "--", target, remote.branch === null ? "HEAD" : `refs/heads/${remote.branch}`]);
    return { r, pin };
  };
  const targetOf = (remote) => (testSeam ? (testSeam.url ?? testSeam.fileUrl)(remote.host, remote.repo) : remote.url);

  const shape = async (dir, meta, remote, over = {}) => {
    const files = meta ? await readFiles(dir) : null;
    const parsedOk = files ? parseFactory(files) : null;
    if (!files || !parsedOk?.ok) return { state: "unavailable", error: over.error ?? meta?.error ?? "invalid", message: messageFor(over.error ?? "invalid", remote.host), url: remote.url, dir };
    const error = over.error ?? meta.error ?? null;
    return { state: error ? "stale" : "fresh", commit: meta.commit, fetchedAt: meta.fetchedAt, lastTry: over.lastTry ?? meta.lastTry, error, message: error ? messageFor(error, remote.host) : "", files, count: parsedOk.count, dir, url: remote.url, resolved: { host: remote.host, repo: remote.repo, branch: remote.branch, folder: remote.folder } };
  };
  const unavailable = (remote, error, extra = {}) => ({ state: "unavailable", error, message: messageFor(error, remote?.host), url: remote?.url ?? "", ...extra });
  const ambiguousResult = (cands) => ({ ok: false, state: "unavailable", error: "ambiguous", code: "ambiguous", message: messageFor("ambiguous"), url: "", candidates: cands.map(({ repo, branch, folder }) => ({ repo, branch, folder })) });

  const unresolvedResult = (cands, error) => ({ ok: false, state: "unavailable", error, code: "unresolved", message: messageFor(error, cands[0]?.host), url: "", candidates: cands.map(({ repo, branch, folder }) => ({ repo, branch, folder })) });

  const validCands = (p) => { const out = []; for (const c of candidatesOf(p)) { try { out.push(remoteOf(c)); } catch { /* an invalid reading is not a candidate */ } } return out; };

  // Which cached candidate exists on disk (offline, or when the remote cannot be asked).
  const cachedOf = async (cands) => { const have = []; for (const c of cands) if (await readMeta(dirOf(c))) have.push(c); return have; };

  async function read(p) {
    const cands = validCands(p);
    if (!cands.length) return unavailable(null, "refused");
    let remote = cands[0];
    if (p.ambiguous === true || cands.length > 1) {
      const have = await cachedOf(cands);
      if (have.length > 1) return ambiguousResult(have);
      if (have.length === 0) return { state: "unavailable", error: null, message: "", url: remote.url };
      remote = have[0];
    }
    const dir = dirOf(remote);
    const meta = await readMeta(dir);
    if (!meta) return { state: "unavailable", error: null, message: "", url: remote.url };
    return shape(dir, meta, remote);
  }

  // Marks the good copy stale (or just records the try) without touching its files. Only a run not older than the one on disk may write.
  const recordTry = (dir, runAt, error, fsx = fs) => locked(dir, async () => {
    const meta = await readMeta(dir, fsx);
    if (!meta) return null;
    if ((meta.runAt ?? 0) > runAt) return meta;
    const next = { ...meta, lastTry: runAt, runAt, error };
    const tmpf = `${dir}/meta.json.tmp-${newId()}`;
    try { await fsx.writeFile(tmpf, JSON.stringify(next)); await fsx.rename(tmpf, `${dir}/meta.json`); } catch (e) { await fs.rm(tmpf, { force: true }).catch(() => {}); throw e; }
    return next;
  });

  // ONE deadline per refresh, shared by candidate resolution, fetch, admission and the cache swap. When the timer fires the fence closes at once
  // (ctl.dead), whichever phase is running or about to start; the work's leftovers are removed once its last in-flight call has returned.
  const newDeadline = () => {
    const ctl = newRun();
    let late = null;
    if (timer) { late = timer(LIMITS.timeoutMs).promise.then(() => { ctl.dead = true; throw new Fail("timeout"); }); late.catch(() => {}); }
    return { ctl, late };
  };
  const underDeadline = async (dl, work, cleanup) => {
    const body = work(dl.ctl);
    if (!dl.late) return body;
    try { return await Promise.race([body, dl.late]); } catch (e) {
      dl.ctl.dead = true;
      const done = body.then(() => {}, () => {}); // the whole body, including every fenced continuation, has ended
      background.add(done); done.finally(() => background.delete(done));
      if (cleanup) { await cleanup(); const tail = done.then(cleanup); background.add(tail); tail.finally(() => background.delete(tail)); }
      throw e;
    }
  };

  // Size of a staging tree (bytes and entries), refused over the caps. Called between git calls.
  const stagingCheck = async (F, dir, maxBytes = lim.stagingBytes, maxEntries = lim.stagingEntries, filesOnly = false) => {
    if (typeof F.measure === "function") {
      const m = await F.measure(dir, { filesOnly });
      if ((m?.entries ?? 0) > maxEntries || (m?.bytes ?? 0) > maxBytes) throw new Fail("limit");
      return;
    }
    let bytes = 0; let n = 0;
    const walk = async (d) => {
      for (const e of await F.readdir(d, { withFileTypes: true }).catch((err) => { if (err?.code === "ENOENT") return []; throw err; })) {
        if (!(filesOnly && e.isDirectory()) && ++n > maxEntries) throw new Fail("limit"); // the schema cap counts files; the staging repo counts every node
        const q = `${d}/${e.name}`;
        if (e.isDirectory()) await walk(q); else { const st = await F.lstat(q).catch((err) => { if (err?.code === "ENOENT") return null; throw err; }); if (st) bytes += st.size; if (bytes > maxBytes) throw new Fail("limit"); }
      }
    };
    await walk(dir);
  };

  // Which of the readings of an ambiguous link exists on the remote. One: use it. None: not found. Several: return them to the caller; never pick.
  async function resolveRemote(p, dl) {
    const cands = validCands(p);
    if (!cands.length) return { result: unavailable(null, "refused") };
    if (p.ambiguous !== true && cands.length === 1) return { remote: cands[0] };
    try {
      const found = await underDeadline(dl, async (ctl) => {
        await fenced(ctl).mkdir(cacheRoot, { recursive: true });
        const yes = []; let errs = 0; let lastErr = "failed";
        for (const c of cands) {
          const { r } = await lsRemote(ctl, c, targetOf(c), cacheRoot).catch((e) => { if (e instanceof Fail && (e.error === "blocked-address" || e.error === "timeout")) throw e; return { r: { code: 1, stderr: "" } }; });
          if (r.code === 0 && /^[0-9a-f]{40}/m.test(String(r.stdout))) yes.push(c);
          else if (r.code !== 0) { errs++; lastErr = classifyFailure(r, c.host).error; }
        }
        return { yes, errs, lastErr };
      });
      if (found.yes.length === 1 && found.errs === 0) return { remote: found.yes[0] }; // unique only when every other reading was conclusively not found
      if (found.yes.length > 1) return { result: ambiguousResult(found.yes) };
      if (found.yes.length === 1) return { result: unresolvedResult(cands, found.lastErr) };
      if (found.errs === 0) return { result: unavailable(cands[0], "notfound") };
      const have = await cachedOf(cands);
      if (have.length === 1) return { remote: have[0], offline: found.lastErr };
      return { result: unavailable(cands[0], found.lastErr) };
    } catch (e) {
      const code = e instanceof Fail ? e.error : "failed";
      const have = await cachedOf(cands);
      if (have.length === 1) return { remote: have[0], offline: code };
      return { result: unavailable(cands[0], code) };
    }
  }

  async function run(remote, runAt, offline, dl) {
    const dir = dirOf(remote);
    const stage = `${cacheRoot}/.stage-${newId()}`;
    const cleanup = () => fs.rm(stage, { recursive: true, force: true }).catch(() => {});
    try {
      if (offline) throw new Fail(offline);
      const res = await underDeadline(dl, async (ctl) => {
        const F = fenced(ctl);
        await F.mkdir(cacheRoot, { recursive: true });
        await F.mkdir(emptyHome, { recursive: true });
        const target = targetOf(remote);
        // Check
        const { r: ls, pin } = await lsRemote(ctl, remote, target, cacheRoot);
        if (ls.code !== 0) fail(ls, remote.host);
        const commit = (/^([0-9a-f]{40}([0-9a-f]{24})?)\t/m.exec(String(ls.stdout)) ?? [])[1];
        if (!commit) throw new Fail("notfound");
        const have = await readMeta(dir, F);
        if (have && have.commit === commit && (await readFiles(dir, F))) { const meta = await recordTry(dir, runAt, null, F); return { kind: "same", meta }; }
        // Fetch
        await F.mkdir(`${stage}/g`, { recursive: true });
        const init = await gitCall(ctl, `${stage}/g`, ["init", "-q", "--template="]);
        if (init.code !== 0) throw new Fail("failed");
        const again = await pinFor(ctl, remote.host); // looked up again: a host that answered public a moment ago may not now
        const fe = (await netCall(ctl, remote, `${stage}/g`, ["fetch", "-q", "--no-tags", "--depth", "1", "--filter=blob:none", "--no-recurse-submodules", "--", target, commit], { pin: again })).r;
        if (fe.code !== 0) { if (/fsck|hasDotgit|badTree|treeNotSorted|zeroPaddedFilemode|fullPathname|hasDot\b|nulInHeader/i.test(String(fe.stderr))) throw new Fail("unsafe"); fail(fe, remote.host); } // fsckObjects refuses a .git tree entry itself
        await stagingCheck(F, `${stage}/g`);
        const lt = await gitCall(ctl, `${stage}/g`, ["ls-tree", "-r", "-z", "--full-tree", commit, ...(remote.folder === "" ? [] : ["--", remote.folder])]);
        if (lt.code !== 0) fail(lt, remote.host);
        const picked = checkTree(parseTree(lt.stdout, remote.folder), remote.folder);
        const files = {};
        let total = 0;
        for (const { rel, oid } of picked) {
          const cap = Math.min(LIMITS.fileBytes, LIMITS.totalBytes - total) + 1; // one byte past the allowance is enough to know it is over
          if (cap <= 1) throw new Fail("limit");
          const { r: cf } = await netCall(ctl, remote, `${stage}/g`, ["cat-file", "blob", oid], { pin: again, cap }); // a missing blob is fetched lazily from the same pinned remote
          if (cf.code !== 0 || String(cf.stderr).trim() !== "") fail(cf, remote.host);
          await stagingCheck(F, `${stage}/g`);
          const text = String(cf.stdout);
          const n = utf8Bytes(text);
          total += n;
          if (n > LIMITS.fileBytes || total > LIMITS.totalBytes) throw new Fail("limit");
          files[rel] = text;
        }
        const ok = parseFactory(files);
        if (!ok.ok) throw new Fail("invalid");
        // Write only schema files, as new regular files, under the private staging root.
        for (const rel of Object.keys(files)) {
          const dst = `${stage}/files/${rel}`;
          await F.mkdir(dst.slice(0, dst.lastIndexOf("/")), { recursive: true });
          await F.writeFile(dst, files[rel], { flag: "wx" });
        }
        await stagingCheck(F, `${stage}/files`, LIMITS.totalBytes, LIMITS.entries, true);
        await F.rm(`${stage}/g`, { recursive: true, force: true });
        await F.writeFile(`${stage}/meta.json`, JSON.stringify({ url: remote.url, commit, fetchedAt: runAt, lastTry: runAt, runAt, error: null, folder: remote.folder, branch: remote.branch }));
        // Admission: inside the same budget. The deadline is checked again after waiting for the lock and after reading the current copy's meta,
        // and a swap is never begun after it. A swap that HAS begun is not cut short: it ends with the new copy in place, or with the old one put back.
        alive(ctl);
        const swapped = await locked(dir, async () => {
          const meta = await readMeta(dir, F); // fenced: it throws if the deadline passed while this callback waited for the lock or for the read
          if (meta && (meta.runAt ?? 0) > runAt) return false;
          await F.mkdir(dir.slice(0, dir.lastIndexOf("/")), { recursive: true });
          alive(ctl); // synchronous: nothing can fire between this check and the first rename below
          const old = meta ? `${dir}.old-${newId()}` : null;
          if (old) await fs.rename(dir, old);
          try { await fs.rename(stage, dir); } catch (e) { if (old) await fs.rename(old, dir).catch(() => {}); throw e; }
          if (old) await fs.rm(old, { recursive: true, force: true }).catch(() => {});
          return true;
        });
        return { kind: "new", commit, swapped };
      }, cleanup);
      if (res.kind === "same") return res.meta ? shape(dir, res.meta, remote) : read(remote);
      if (!res.swapped) await cleanup();
      return read(remote);
    } catch (e) {
      await cleanup();
      const error = e instanceof Fail ? e.error : "failed";
      // A timed-out run may still hold the cache lock (a pending read or rename): the stale mark is written in the background so the caller is never held by it.
      if (error === "timeout") { const w = recordTry(dir, runAt, error).catch(() => {}); background.add(w); w.finally(() => background.delete(w)); } else await recordTry(dir, runAt, error).catch(() => {});
      const meta = await readMeta(dir);
      if (!meta) return unavailable(remote, error);
      return shape(dir, meta, remote, { error, lastTry: runAt });
    }
  }

  // refresh(url or parsed link, {force, abandon}): force is the Refresh button; without it a try within 5 minutes is not repeated.
  // abandon: a promise that, when it settles, makes the caller stop waiting; the run goes on in the background and can no longer replace a newer result.
  async function refresh(p, { force = false, abandon } = {}) {
    const cands = validCands(p);
    if (!cands.length) return unavailable(null, "refused");
    const ikey = JSON.stringify(cands.map((c) => keyOf(c)));
    if (!force) { // a try in the last 5 minutes is not repeated (no network at all, not even to resolve a link)
      const have = await cachedOf(cands);
      if (have.length === 1) {
        const meta = await readMeta(dirOf(have[0]));
        if (meta && now() - (meta.lastTry ?? 0) < LIMITS.minRefreshMs) return shape(dirOf(have[0]), meta, have[0]);
      }
    }
    let p1 = inflight.get(ikey);
    if (!p1) {
      const runAt = now();
      p1 = (async () => {
        const dl = newDeadline();
        const got = await resolveRemote(p, dl);
        if (got.result) return got.result;
        return run(got.remote, runAt, got.offline, dl);
      })().finally(() => { if (inflight.get(ikey) === p1) inflight.delete(ikey); background.delete(p1); });
      inflight.set(ikey, p1);
      background.add(p1);
    }
    if (!abandon) return p1;
    const gave = Symbol("abandon");
    const first = await Promise.race([p1, Promise.resolve(abandon).then(() => gave)]);
    if (first !== gave) return first;
    if (inflight.get(ikey) === p1) inflight.delete(ikey);
    const have = await cachedOf(cands);
    if (have.length !== 1) return unavailable(cands[0], "timeout");
    const meta = await readMeta(dirOf(have[0]));
    return meta ? shape(dirOf(have[0]), meta, have[0], { error: "timeout" }) : unavailable(have[0], "timeout");
  }

  // Resolves when every run started here has ended, whoever stopped waiting for it.
  const settled = async () => { while (background.size) await Promise.allSettled([...background]); };

  return { refresh, read, settled };
}
