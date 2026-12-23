// Canonical copy lives in mods/_lib. Pure: the FactoryImport dry run, Compare, the Squads status column and the factory bar (F6, scope 5-9, R1, R7-R10).
// No fs, no exec, no network, no env. The caller reads the snapshot and the local facts and passes them in; this module only decides and describes.
// One importer: the plan and the write are herd-export factoryPlan/apply. This module adds what the person sees and what a confirm binds.
import { parseFactory, parseUrl } from "./factory.js";
import { factoryPlan, apply, sha256, sha256Async, stableJson, sameJson, prewarmFactoryPlan } from "./herd-export.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const COMMIT = /^[0-9a-f]{7,64}$/;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Section 8 of the scope. The square brackets are filled by the code; nothing else in the text is computed.
export const WORDING = {
  template: [
    "Import a local copy of [N agents] and [M squads] from [host/repository/folder] at [resolved commit].",
    "Review every launch command and instruction below, including existing agents that these squads use. The list shows the full command, not a short form.",
    "Items that already exist and differ are kept unchanged. Compare shows the differences.",
    "Importing runs nothing. A command runs only when you start an agent or squad, and then it runs with your user permissions.",
    "Agent instructions come from the factory and are untrusted text. Drover does not run them in a sandbox and does not audit them.",
    "Refreshing the factory never changes the copies you imported. No environment values or secrets are imported.",
    "Clicking Import confirms this exact plan.",
  ].join("\n\n"),
  cancel: "Cancel",
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const buttonLabel = (n, updates = 0) => (updates > 0
  ? (n > 0 ? `Import ${n} new, update ${updates}` : `Update ${plural(updates, "item")}`)
  : `Import ${plural(n, "new item")}`);

export function dialogText({ agents, squads, source, commit }) {
  return WORDING.template
    .replace("[N agents]", () => plural(agents, "agent"))
    .replace("[M squads]", () => plural(squads, "squad"))
    .replace("[host/repository/folder]", () => source)
    .replace("[resolved commit]", () => commit);
}

// host/repository/folder of a factory address, or null when it is not one.
export function sourceOf(url) {
  const u = parseUrl(typeof url === "string" ? url : "");
  if (!u.ok) return null;
  return `${u.host}/${u.repo}${u.folder ? `/${u.folder}` : ""}`;
}

const STATE = { add: ["add", "Add"], overwrite: ["overwrite", "Update from factory"], keep: ["differs", "Differs · yours kept"], skip: ["skip", "Skip"], blocked: ["blocked", "Blocked"] };

// Why a row is blocked, in words. A secret-shaped value is never echoed: only the field and the rule name.
function reasonOf(blocked) {
  return (Array.isArray(blocked) ? blocked : []).map((b) => {
    if (b.code === "secret") return `Looks like a secret in ${b.field ?? "a field"}${b.rule ? ` (${b.rule})` : ""}; the value is hidden`;
    if (b.code === "ref-missing" || b.code === "ref-unavailable") return `Uses an agent that is not available${b.ref ? ` (${b.ref})` : ""}`;
    if (typeof b.text === "string") return b.text;
    return `Not valid${b.field ? `: ${b.field}` : ""}`;
  }).join("; ");
}

// Choices the person can make in Review import: skip a new item, or explicitly overwrite a differing agent/squad (with required acks).
// Souls remain add/skip/keep-only and are never overwritten.
function sanitizePicks(picks) {
  const out = {};
  if (!isObj(picks)) return out;
  for (const k of Object.keys(picks).sort()) {
    if (!/^(agent|squad|soul):/.test(k) || !isObj(picks[k])) continue;
    const v = picks[k];
    if (k.startsWith("soul:")) {
      if (v.action === "skip") out[k] = { action: "skip" };
      continue;
    }
    const e = {};
    if (v.action === "skip" || v.action === "overwrite") e.action = v.action;
    if (v.ackEnv === true) e.ackEnv = true;
    if (v.ackSoul === true) e.ackSoul = true;
    if (Object.keys(e).length) out[k] = e;
  }
  return out;
}

const empty = (extra) => ({
  ok: false, errors: [], rows: [], counts: { agents: 0, squads: 0, newItems: 0, updates: 0, held: 0, differs: 0, skip: 0, blocked: 0 },
  buttonLabel: buttonLabel(0), canImport: false, why: "", text: "", token: null, picks: {}, commit: "", url: "", source: "", ...extra,
});

const hide = (obj, name, value) => Object.defineProperty(obj, name, { value, enumerable: false });

// Exact serialized size of stableJson while it is within the legacy-token cutoff; past the cutoff the exact total is irrelevant.
// Long strings have a length floor of their characters plus quotes, so a large row is rejected without serializing every row.
const stableJsonLength = (v, limit = 65536) => {
  let n = 0;
  const primitive = (x) => {
    if (typeof x === "string" && n + x.length + 2 > limit) { n = limit + 1; return; }
    n += (JSON.stringify(x) ?? "null").length;
  };
  const walk = (x) => {
    if (n > limit) return;
    if (Array.isArray(x)) {
      n += 2;
      for (let i = 0; i < x.length && n <= limit; i++) {
        if (i) n++;
        walk(x[i] === undefined ? null : x[i]);
      }
      return;
    }
    if (isObj(x)) {
      n += 2;
      const keys = Object.keys(x).filter((k) => x[k] !== undefined);
      for (let i = 0; i < keys.length && n <= limit; i++) {
        if (i) n++;
        n += JSON.stringify(keys[i]).length + 1;
        walk(x[keys[i]]);
      }
      return;
    }
    primitive(x);
  };
  walk(v);
  return n;
};

const fileDigestMap = (files) => Object.fromEntries(Object.keys(files).sort().map((k) => [k, typeof files[k] === "string" ? { s: sha256(files[k]) } : { j: stableJson(files[k]) }]));
const filesDigest = (files) => sha256(stableJson(fileDigestMap(files)));
const catalogInput = (res) => {
  const files = isObj(res?.files) ? res.files : null;
  return stableJson({
    state: res?.state ?? null, commit: res?.commit ?? null, fetchedAt: res?.fetchedAt ?? null, lastTry: res?.lastTry ?? null, error: res?.error ?? null,
    files: files ? fileDigestMap(files) : null,
  });
};

// Parsing is pure and the catalog is content-addressed already. Keep a small content-keyed parse memo so preview,
// verify, confirm and Compare do not parse the same immutable catalog bytes four times. A mutation changes the key.
const PARSE_CACHE_LIMIT = 8;
const parseCache = new Map();
const parseFactoryCached = (files) => {
  const key = filesDigest(files);
  if (parseCache.has(key)) return parseCache.get(key);
  const parsed = parseFactory(files);
  parseCache.delete(key);
  parseCache.set(key, parsed);
  while (parseCache.size > PARSE_CACHE_LIMIT) parseCache.delete(parseCache.keys().next().value);
  return parsed;
};

// Async preparation for the synchronous importView/confirmImport pair. It hashes exactly the large content those
// functions will need (catalog, config, souls and the virtual import file), yielding through the host primitive.
export async function prewarmImport(cfg, snapshot, ctx = {}, yielder) {
  if (!isObj(snapshot) || !isObj(snapshot.files)) return false;
  for (const k of Object.keys(snapshot.files).sort()) if (typeof snapshot.files[k] === "string") await sha256Async(snapshot.files[k], yielder);
  await sha256Async(catalogInput(snapshot), yielder);
  const parsed = parseFactoryCached(snapshot.files);
  if (!parsed.ok) return false;
  const factory = { origin: { url: typeof snapshot.url === "string" ? snapshot.url : "", commit: typeof snapshot.commit === "string" ? snapshot.commit : "" }, agents: parsed.agents, squads: parsed.squads, souls: parsed.souls };
  await prewarmFactoryPlan(cfg, factory, ctx, yielder);
  return true;
}

// cfg: the local herd. snapshot: { files: {path: text}, commit, url, fetchedAt, stale, error }. ctx: the local facts of herd-export plan.
// picks: { "agent:<id>": { action: "skip" } }. The result is plain data (plus the hidden plan that confirmImport applies).
export function importView(cfg, snapshot, ctx = {}, picks = {}) {
  const chosen = sanitizePicks(picks);
  const base = (extra) => empty({ picks: chosen, ...extra });
  if (!isObj(snapshot) || !isObj(snapshot.files)) return base({ why: "There is no factory to import", errors: ["No factory snapshot"] });
  const commit = typeof snapshot.commit === "string" ? snapshot.commit : "";
  const url = typeof snapshot.url === "string" ? snapshot.url : "";
  const source = sourceOf(url);
  const meta = { commit, url, source: source ?? "" };
  if (!COMMIT.test(commit)) return base({ ...meta, why: "The factory has no resolved commit; refresh it first", errors: ["No resolved commit"] });
  if (source === null) return base({ ...meta, why: "The factory address is not valid", errors: ["The factory address is not valid"] });

  const parsed = parseFactoryCached(snapshot.files);
  if (!parsed.ok) {
    const errors = parsed.errors.map((e) => `${e.path ? `${e.path}: ` : ""}${e.message ?? e.rule}`);
    return base({ ...meta, why: "The factory is not valid; nothing can be imported", errors });
  }
  const factory = { origin: { url, commit }, agents: parsed.agents, squads: parsed.squads, souls: parsed.souls };
  const plan = factoryPlan(cfg, factory, ctx, chosen);
  if (!plan.ok) return base({ ...meta, why: "The plan could not be made", errors: plan.errors.slice() });

  const details = {};
  // Soul text is shown only from planner rows that were not blocked: a blocked (secret-shaped) soul never reaches a row, an agent or Compare.
  const soulTexts = {};
  for (const r of plan.rows) if (r.kind === "soul" && r.action !== "blocked" && r.item && typeof r.item.text === "string") soulTexts[r.id] = r.item.text;
  const localTexts = isObj(ctx.localSoulTexts) ? ctx.localSoulTexts : {};
  const textOf = (map, name) => (name && own(map, name) ? map[name] : "");
  // The soul text a start would read, by the planner's own kept-or-added result: a kept local soul wins over the incoming one (with or without a
  // local agent record), an added soul is the incoming text, a soul that is not written (skipped, blocked) is nothing; no row = what is local.
  const soulNow = {};
  for (const r of plan.rows) if (r.kind === "soul" && r.action !== "blocked") soulNow[r.id] = r.existing ? r.existing.text : r.action === "add" && r.item ? r.item.text : "";
  const soulUsed = (name) => (!name ? "" : own(soulNow, name) ? soulNow[name] : textOf(localTexts, name));
  // The agents a NEW squad of this plan uses, whatever their own row says: they stay inspectable.
  const used = new Set();
  for (const r of plan.rows) if (r.kind === "squad" && r.action === "add" && r.item) for (const id of [r.item.leader, ...r.item.members.map((m) => m.agent)]) used.add(id);
  const rows = plan.rows.map((r) => {
    const [state, stateLabel] = STATE[r.action] ?? ["blocked", "Blocked"];
    const it = r.item;
    const row = {
      key: r.key, kind: r.kind, id: r.id, name: r.name, state, stateLabel,
      reason: r.action === "blocked" ? reasonOf(r.blocked) : "",
      warnings: (r.warnings ?? []).map((w) => w.text),
      pendingAck: Array.isArray(r.pendingAck) ? r.pendingAck.slice() : [],
      held: Array.isArray(r.pendingAck) && r.pendingAck.length > 0,
    };
    if (r.kind === "agent") {
      row.command = it ? it.command : "";
      row.instructions = it ? textOf(soulTexts, it.soul) : "";
      row.soul = it?.soul ?? "";
      row.inUse = used.has(r.id);
      row.hasEnv = Boolean(r.hasEnv);
      row.envNames = Array.isArray(r.envNames) ? r.envNames.slice() : [];
      row.ackEnv = chosen[r.key]?.ackEnv === true;
      row.ackSoul = chosen[r.key]?.ackSoul === true;
      if (r.existing) row.localCommand = r.existing.command;
      if (it && (row.inUse || state === "differs" || state === "add" || state === "overwrite")) {
        // What a start would really use: your agent when kept, or the incoming command/soul when added or explicitly updated (preserving your Extra instructions).
        const mine = r.existing;
        const takingIncoming = !mine || state === "overwrite";
        const soulName = takingIncoming ? it.soul ?? "" : mine.soul ?? "";
        row.effective = {
          command: takingIncoming ? it.command : mine.command,
          extra: mine ? mine.instructions ?? "" : "",
          soul: soulName,
          soulText: soulUsed(soulName),
          sharedRules: soulUsed("_herd"),
          ...(mine && state !== "overwrite" ? { incomingCommand: it.command, incomingSoulText: textOf(soulTexts, it.soul) } : {}),
          ...(mine && state === "overwrite" ? { previousCommand: mine.command } : {}),
        };
      }
      if (it) {
        const local = r.existing ? { name: r.existing.name, soul: r.existing.soul ?? "", command: r.existing.command, instructions: r.existing.instructions ?? "", soulText: textOf(localTexts, r.existing.soul), version: r.existing.version } : null;
        details[r.key] = { key: r.key, kind: "agent", id: r.id, local, incoming: { name: it.name, soul: it.soul ?? "", command: it.command, instructions: "", soulText: textOf(soulTexts, it.soul), version: factory.agents.find((a) => a.id === r.id)?.version ?? 1 } };
      }
    } else if (r.kind === "squad") {
      row.leader = it ? it.leader : "";
      row.members = it ? it.members.map((m) => ({ agent: m.agent, role: m.role })) : [];
      if (it && r.action === "add") row.uses = [...new Set([it.leader, ...it.members.map((m) => m.agent)])];
      if (r.clashes) row.clashes = r.clashes.map((c) => ({ agent: c.agent, localCommand: c.localCommand, incomingCommand: c.incomingCommand }));
      if (it) {
        const ex = (cfg.squads ?? []).find((s) => s.id === r.id);
        details[r.key] = {
          key: r.key, kind: "squad", id: r.id,
          local: ex ? { name: ex.name, leader: ex.leader, members: ex.members.map((m) => ({ agent: m.agent, role: m.role })), version: ex.version } : null,
          incoming: { name: it.name, leader: it.leader, members: row.members },
        };
      }
    } else if (r.kind === "soul") {
      row.text = it ? it.text : "";
      if (r.existing) row.localText = r.existing.text;
      if (it) details[r.key] = { key: r.key, kind: "soul", id: r.id, local: r.existing ? { name: r.id, soulText: r.existing.text } : null, incoming: { name: r.id, soulText: it.text } };
    }
    return row;
  });

  const adds = plan.rows.filter((r) => (r.action === "add" || r.action === "copy") && !(r.pendingAck ?? []).length).length;
  const updates = plan.rows.filter((r) => r.action === "overwrite" && !(r.pendingAck ?? []).length).length;
  const writes = adds + updates;
  const counts = {
    agents: parsed.count.agents, squads: parsed.count.squads, newItems: adds, updates,
    held: rows.filter((r) => r.held).length, differs: rows.filter((r) => r.state === "differs").length,
    skip: rows.filter((r) => r.state === "skip").length, blocked: rows.filter((r) => r.state === "blocked").length,
  };
  let why = "";
  if (snapshot.stale === true) why = "The factory is offline: this is the last copy that was fetched. Refresh before importing.";
  else if (counts.blocked) why = `${plural(counts.blocked, "row")} blocked: a blocked row stops the whole plan. Fix the factory, then refresh.`;
  else if (counts.held) why = "Tick the acknowledgement on each held item before confirming.";
  else if (writes === 0) why = "Nothing new to import.";
  const canImport = why === "";
  // Rows carry the full soul texts only so the person can read them. Small plans keep the exact legacy token bytes;
  // a large plan must not hash that display text again. Its content is already bound by plan.token (file, herd, facts
  // and choices), so the large-row component is a compact structural digest of the rows rather than their full text.
  let rowsDigest;
  if (stableJsonLength(plan.rows) <= 65536) rowsDigest = sha256(stableJson(plan.rows));
  else {
    const compactRows = plan.rows.map((r) => [r.key, r.kind, r.id, r.name, r.action, r.blocked ?? [], r.warnings ?? [], r.pendingAck ?? []]);
    rowsDigest = sha256(stableJson(compactRows));
  }
  const token = sha256(stableJson({ v: 1, commit, url, plan: plan.token, rows: rowsDigest }));

  const view = {
    ok: true, errors: [], stale: snapshot.stale === true, rows, counts, buttonLabel: buttonLabel(adds, updates), canImport, why, token, picks: chosen, commit, url, source,
    text: dialogText({ agents: parsed.count.agents, squads: parsed.count.squads, source, commit }),
    cancelLabel: WORDING.cancel,
  };
  hide(view, "plan", plan);
  hide(view, "details", details);
  return view;
}

// The Import click. The plan is rebuilt from the snapshot and the local facts as they are now; if it is not exactly the one
// that was previewed (new commit, other rows, any local change, other choices) the confirm is stale and writes nothing.
// Returns herd-export apply's result ({config, applied, held, souls}), or {stale: true}, or {error}. It never starts anything.
export function confirmImport(view, cfg, snapshot, ctx = {}, picks) {
  if (!isObj(view) || !view.canImport || !view.plan) return { error: view?.why || "This plan cannot be confirmed" };
  const fresh = importView(cfg, snapshot, ctx, picks === undefined ? view.picks : picks);
  if (fresh.token !== view.token) return { stale: true };
  if (!fresh.canImport) return { error: fresh.why };
  const r = apply(cfg, fresh.plan, ctx);
  if (r.stale) return { stale: true };
  return r;
}

// Cancel writes nothing, by construction: it is not given the config.
export const cancelImport = () => ({ written: false });

// Compare is read-only: a copy of what is local and what is incoming. null for a row that cannot be compared.
// Pure ES JSON deep copy so it runs identically in Herdr's QuickJS runtime.
export function compare(view, key) {
  const d = isObj(view) && view.details && own(view.details, key) ? view.details[key] : null;
  return d ? JSON.parse(JSON.stringify(d)) : null;
}

const same = (a, b) => a.name === b.name && a.leader === b.leader && stableJson(a.members.map((m) => ({ agent: m.agent, role: m.role }))) === stableJson(b.members.map((m) => ({ agent: m.agent, role: m.role })));

// The Squads table: yours first, then what the factory has that you do not.
// Status: Same / "Differs · yours kept" / New in factory / Yours only. Source: Factory (in the factory, or imported from one) / Yours.
export function squadStatus(cfg, parsed) {
  const theirs = parsed && parsed.ok === true && Array.isArray(parsed.squads) ? parsed.squads : [];
  const mine = Array.isArray(cfg?.squads) ? cfg.squads : [];
  const out = mine.map((s) => {
    const f = theirs.find((x) => x.id === s.id);
    const status = !f ? "Yours only" : same(s, f) ? "Same" : "Differs · yours kept";
    return { id: s.id, name: s.name, leader: s.leader, members: s.members.length, source: f || s.origin ? "Factory" : "Yours", status };
  });
  for (const f of theirs) if (!mine.some((s) => s.id === f.id)) out.push({ id: f.id, name: f.name, leader: f.leader, members: f.members.length, source: "Factory", status: "New in factory" });
  return out;
}

const hhmm = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function ago(t, now) {
  const m = Math.floor((now - t) / 60000);
  if (m < 1) return "Fetched just now";
  if (m < 60) return `Fetched ${m} min ago`;
  if (m < 1440) return `Fetched ${Math.floor(m / 60)} h ago`;
  return `Fetched ${Math.floor(m / 1440)} d ago`;
}

// The factory bar of the Squads page. meta: { url, commit, fetchedAt, lastTry, stale, unavailable, error, remoteCommit }.
// counts: view.counts (or null). opts: { now, formatTime, importedCommits }.
export function barView(meta, counts, opts = {}) {
  const now = Number.isFinite(opts.now) ? opts.now : 0;
  const fmt = typeof opts.formatTime === "function" ? opts.formatTime : hhmm;
  const none = { empty: true, source: "No factory set", fetched: null, counts: null, staleBadge: null, updateAvailable: false, updateLabel: null, canReview: false };
  if (!isObj(meta) || typeof meta.url !== "string" || meta.url === "") return none;
  const u = parseUrl(meta.url);
  const source = u.ok ? `${u.host}/${u.repo} · ${meta.branch ?? u.branch ?? "default branch"} · /${meta.folder ?? u.folder ?? ""}` : "Invalid factory address";
  const unavailable = meta.unavailable === true;
  const hasCounts = isObj(counts) && !unavailable;
  const stamp = Number.isFinite(meta.lastTry) ? meta.lastTry : meta.fetchedAt;
  const imported = Array.isArray(opts.importedCommits) ? opts.importedCommits : [];
  const updateAvailable = !unavailable && ((typeof meta.remoteCommit === "string" && meta.remoteCommit !== "" && meta.remoteCommit !== meta.commit) || (typeof meta.commit === "string" && imported.some((c) => c !== meta.commit)));
  return {
    empty: false, source,
    fetched: unavailable ? "Unavailable" : Number.isFinite(meta.fetchedAt) ? ago(meta.fetchedAt, now) : null,
    counts: hasCounts ? `${plural(counts.squads, "squad")}, ${plural(counts.agents, "agent")} · ${counts.newItems} new, ${counts.differs} differs` : null,
    staleBadge: meta.stale === true && Number.isFinite(stamp) ? `Last checked ${fmt(stamp)} · offline` : null,
    updateAvailable, updateLabel: updateAvailable ? "Update available" : null,
    canReview: u.ok && !unavailable && hasCounts,
  };
}

// Is `fresh` (a view rebuilt just now) the plan that `reviewed` confirmed? Same source, same choices, same normalized rows (what would be written).
// `created`: the soul names this run wrote since the preview: their rows now read "skip" (the file exists), and they count as the add that was confirmed.
export function sameConfirmedPlan(reviewed, fresh, created = []) {
  if (!isObj(reviewed) || !isObj(fresh) || !reviewed.plan || !fresh.plan || fresh.ok !== true || fresh.stale || fresh.counts.blocked) return false;
  if (created.length === 0 && reviewed.token !== fresh.token) return false;
  const sig = (v, mine) => ({
    commit: v.commit, url: v.url, picks: v.picks,
    rows: v.plan.rows.map((r) => [r.key, r.kind, r.kind === "soul" && r.action === "skip" && mine.includes(r.id) ? "add" : r.action, r.item ?? null, r.blocked ?? []]),
  });
  return sameJson(sig(reviewed, []), sig(fresh, created));
}

// The local facts of the preview (soul texts, env files) against those read now. The souls this run wrote may appear; nothing else may change.
export function sameLocalFacts(a, b, written = []) {
  if (!isObj(a) || !isObj(b) || !isObj(a.localSoulTexts) || !isObj(b.localSoulTexts) || !(a.envIds instanceof Set) || !(b.envIds instanceof Set)) return false;
  for (const k of new Set([...Object.keys(a.localSoulTexts), ...Object.keys(b.localSoulTexts)])) if (!written.includes(k) && a.localSoulTexts[k] !== b.localSoulTexts[k]) return false;
  return a.envIds.size === b.envIds.size && [...a.envIds].every((x) => b.envIds.has(x));
}

const catalogShape = (res) => ({ state: res?.state ?? null, commit: res?.commit ?? null, fetchedAt: res?.fetchedAt ?? null, lastTry: res?.lastTry ?? null, error: res?.error ?? null, files: res?.files ?? null });
export const sameCatalog = (a, b) => sameJson(catalogShape(a), catalogShape(b));

// Full content identity of a catalog read: the metadata AND the files (a changed file at the same commit and time stamps is a change).
export const catalogDigest = (res) => sha256(catalogInput(res));

// Two reads of the local facts that must be equal (soul texts, env files). A read that failed is never equal.
export function sameExactFacts(a, b) {
  const ok = (x) => isObj(x) && isObj(x.localSoulTexts) && x.envIds instanceof Set;
  if (!ok(a) || !ok(b)) return false;
  const ka = Object.keys(a.localSoulTexts), kb = Object.keys(b.localSoulTexts);
  if (ka.length !== kb.length || !ka.every((k) => own(b.localSoulTexts, k) && a.localSoulTexts[k] === b.localSoulTexts[k])) return false;
  return a.envIds.size === b.envIds.size && [...a.envIds].every((x) => b.envIds.has(x));
}
