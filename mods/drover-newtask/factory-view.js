// Canonical copy lives in mods/_lib. Pure: the FactoryImport dry run, Compare, the Squads status column and the factory bar (F6, scope 5-9, R1, R7-R10).
// No fs, no exec, no network, no env. The caller reads the snapshot and the local facts and passes them in; this module only decides and describes.
// One importer: the plan and the write are herd-export factoryPlan/apply. This module adds what the person sees and what a confirm binds.
import { parseFactory, parseUrl } from "./factory.js";
import { factoryPlan, apply, sha256, sha256Async, stableJson, sameJson, prewarmFactoryPlan } from "./herd-export.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const COMMIT = /^[0-9a-f]{7,64}$/;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// The two lines the dialog shows above the rows. Everything else (commands, instructions) is in Details, closed by default.
export const WORDING = {
  safety: "Importing runs nothing: a command runs only when an agent starts. Instructions are untrusted text; review them.",
  cancel: "Cancel",
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = (t) => `${t.slice(0, 1).toUpperCase()}${t.slice(1)}`;
const oneLine = (t, max = 100) => { const x = String(t ?? "").replace(/\s+/g, " ").trim(); return x.length > max ? `${x.slice(0, max - 1)}…` : x; };

// The button says what it will do: "Restore 11, add 1, update 2". With nothing ticked it is a plain "Import" (and disabled, with a reason beside it).
export function importLabel({ restore = 0, add = 0, update = 0 } = {}) {
  const parts = [restore > 0 ? `restore ${restore}` : "", add > 0 ? `add ${add}` : "", update > 0 ? `update ${update}` : ""].filter(Boolean);
  return parts.length ? cap(parts.join(", ")) : "Import";
}

// The header line: where the factory is and which commit. The full commit stays in view.fullCommit for Details.
export const headerOf = (source, commit) => `${source} @ ${commit.slice(0, 7)}`;

// host/repository/folder of a factory address, or null when it is not one.
export function sourceOf(url) {
  const u = parseUrl(typeof url === "string" ? url : "");
  if (!u.ok) return null;
  return `${u.host}/${u.repo}${u.folder ? `/${u.folder}` : ""}`;
}

const STATE_LABEL = { new: "New agent", "instructions-missing": "Instructions missing", update: "Update available", "up-to-date": "Up to date", blocked: "Blocked" };
const RULES_LABEL = { "instructions-missing": "Rules missing", update: "Update available" };
const RULES_NOTE = "Rules read by every agent before its own instructions. Not an agent.";
const FILTERED = new Set(["command-changed", "instructions-changed", "soul-differs"]); // the state and the parts already say these

// Why a row is blocked, in words. A secret-shaped value is never echoed: only the field and the rule name.
function reasonOf(blocked) {
  return (Array.isArray(blocked) ? blocked : []).map((b) => {
    if (b.code === "secret") return `Looks like a secret in ${b.field ?? "a field"}${b.rule ? ` (${b.rule})` : ""}; the value is hidden`;
    if (b.code === "ref-missing" || b.code === "ref-unavailable") return `Uses an agent that is not available${b.ref ? ` (${b.ref})` : ""}`;
    if (typeof b.text === "string") return b.text;
    return `Not valid${b.field ? `: ${b.field}` : ""}`;
  }).join("; ");
}

// The person's ticks: { "agent:<id>": { add?, restore?, update?: boolean, ackEnv?, ackSoul?: true }, "squad:<id>": { add?, update? }, "rules:_herd": { restore?, update? } }.
// A tick the person did not touch is absent and takes its default. Anything else (the old Skip/Update picks, a soul key) is ignored: it can never hold a plan.
function sanitizePicks(picks) {
  const out = {};
  if (!isObj(picks)) return out;
  for (const k of Object.keys(picks).sort()) {
    if (!/^(agent|squad):.+|^rules:_herd$/.test(k) || !isObj(picks[k])) continue;
    const v = picks[k], e = {};
    for (const p of ["add", "restore", "update"]) if (typeof v[p] === "boolean") e[p] = v[p];
    if (v.ackEnv === true) e.ackEnv = true;
    if (v.ackSoul === true) e.ackSoul = true;
    if (Object.keys(e).length) out[k] = e;
  }
  return out;
}

const emptyFooter = (reason) => ({ label: importLabel(), reason, confirmations: [] });
const empty = (extra) => ({
  ok: false, errors: [], rows: [], upToDate: null, updateAll: { available: 0, on: false },
  counts: { agents: 0, squads: 0, newItems: 0, updates: 0, held: 0, differs: 0, skip: 0, blocked: 0 },
  buttonLabel: importLabel(), footer: emptyFooter(extra?.why ?? ""), canImport: false, why: "", text: "", header: "", safety: WORDING.safety, fullCommit: "", token: null, picks: {}, commit: "", url: "", source: "", ...extra,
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

const WRITE_ACTIONS = ["add", "copy", "overwrite"];

// cfg: the local herd. snapshot: { files: {path: text}, commit, url, fetchedAt, stale, error }. ctx: the local facts of herd-export plan.
// picks: the person's ticks (see sanitizePicks). The result is plain data (plus the hidden plan that confirmImport applies).
//
// One row per agent (its instructions belong to it), one "Shared rules" row for _herd, one row per new or different squad; what is identical collapses into view.upToDate.
// The ticks compile to the choices of the one planner (herd-export): an agent brings its instructions, a squad brings its missing agents, so no tick can leave a hold
// that is not on screen. Two passes: the first plan (no choices) tells what differs, the second is the plan the ticks stand for.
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
  const plan1 = factoryPlan(cfg, factory, ctx, {});
  if (!plan1.ok) return base({ ...meta, why: "The plan could not be made", errors: plan1.errors.slice() });

  const localTexts = isObj(ctx.localSoulTexts) ? ctx.localSoulTexts : {};
  const textOf = (map, name) => (name && own(map, name) && typeof map[name] === "string" ? map[name] : "");
  const factorySoul = (name) => (name && own(parsed.souls, name) && typeof parsed.souls[name] === "string" ? parsed.souls[name] : undefined);
  const tick = (key, part, def) => (typeof chosen[key]?.[part] === "boolean" ? chosen[key][part] : def);
  const p1 = new Map(plan1.rows.map((r) => [r.key, r]));
  const localAgent = (id) => (cfg.agents ?? []).find((a) => a.id === id);
  const localSquad = (id) => (cfg.squads ?? []).find((s) => s.id === id);
  const fileOf = (name) => `${name}.md`;
  const legacy = new Set(Array.isArray(ctx.legacySouls) ? ctx.legacySouls : []); // texts read from the installed mod file: an update is a data copy
  const LEGACY_NOTE = "Your copy is the older installed file; Update saves the new text as your own copy in your data folder and leaves the installed file as it is.";

  // ---- pass 1: what each item is, before any tick
  const soulBlock = (name) => { const r = name ? p1.get(`soul:${name}`) : null; return r?.action === "blocked" ? r.blocked : null; };
  const agents = [], squads = [], hard = [];
  for (const r1 of plan1.rows) {
    if (r1.kind === "agent") {
      const ex = r1.id ? localAgent(r1.id) : undefined;
      const fa = r1.id ? factory.agents.find((a) => a.id === r1.id) : undefined;
      const orphan = r1.action === "blocked" && !ex && r1.blocked.length > 0 && r1.blocked.every((b) => b.code === "env-orphan"); // clears by leaving the agent out
      const viaSoul = fa && !ex ? soulBlock(fa.soul) : fa ? soulBlock(fa.soul) : null;
      if ((r1.action === "blocked" && !orphan) || viaSoul || !fa) { hard.push({ key: r1.key, kind: "agent", id: r1.id, reason: reasonOf(viaSoul ?? r1.blocked) }); continue; }
      const soulName = fa.soul, soulText = factorySoul(soulName);
      const soulSt = !soulName || soulText === undefined ? "none" : !own(localTexts, soulName) ? "missing" : localTexts[soulName] === soulText ? "same" : "differs";
      agents.push({ key: r1.key, id: r1.id, ex, fa, soulName, soulText, soulSt, recordDiff: Boolean(ex) && r1.action === "keep" });
    } else if (r1.kind === "squad") {
      const ex = r1.id ? localSquad(r1.id) : undefined;
      const fs = r1.id ? factory.squads.find((s) => s.id === r1.id) : undefined;
      const refBlock = r1.action === "blocked" && r1.blocked.every((b) => b.code === "ref-unavailable" || b.code === "ref-missing");
      if ((r1.action === "blocked" && !refBlock) || !fs) { hard.push({ key: r1.key, kind: "squad", id: r1.id, reason: reasonOf(r1.blocked) }); continue; }
      squads.push({ key: r1.key, id: r1.id, ex, fs, same: Boolean(ex) && r1.action === "skip", refs: [...new Set([fs.leader, ...fs.members.map((m) => m.agent)])] });
    }
  }
  const rulesText = factorySoul("_herd");
  const rulesBlock = soulBlock("_herd");
  let rules = null;
  if (rulesBlock) hard.push({ key: "rules:_herd", kind: "rules", id: "_herd", reason: reasonOf(rulesBlock) });
  else if (rulesText !== undefined) rules = { key: "rules:_herd", st: !own(localTexts, "_herd") ? "missing" : localTexts._herd === rulesText ? "same" : "differs" };
  // a soul file that is not valid and that no agent names has no row of its own to hang on: it still stops the plan, by name of its position
  const named = new Set(factory.agents.map((a) => a.soul).filter(Boolean));
  for (const r of plan1.rows) if (r.kind === "soul" && r.action === "blocked" && r.id !== "_herd" && !named.has(r.id)) hard.push({ key: r.key, kind: "file", id: r.id, reason: reasonOf(r.blocked) });

  // ---- the ticks
  const squadState = (s) => (s.ex ? (s.same ? "same" : "differs") : "new");
  const squadPart = (s) => { const st = squadState(s); return st === "new" ? "add" : st === "differs" ? "update" : null; };
  const squadOn = (s) => { const p = squadPart(s); return p ? tick(s.key, p, p === "add") : false; };
  const impliedBy = new Map(); // new agent id -> squads that need it
  for (const s of squads) if (squadOn(s)) for (const ref of s.refs) if (agents.some((a) => a.id === ref && !a.ex)) impliedBy.set(ref, [...(impliedBy.get(ref) ?? []), s.id]);
  const needAdd = new Set(), needOver = new Set(), bringers = {};
  const bring = (name, how, id) => { (how === "add" ? needAdd : needOver).add(name); (bringers[name] ??= []).push({ id, how }); };
  for (const a of agents) {
    if (!a.ex) {
      const picked = tick(a.key, "add", true), implied = impliedBy.get(a.id) ?? [];
      a.add = { picked, implied, checked: picked || implied.length > 0 };
      if (a.add.checked && a.soulSt === "missing") bring(a.soulName, "add", a.id);
    } else {
      const hasUpdate = a.recordDiff || a.soulSt === "differs";
      a.update = hasUpdate ? { picked: tick(a.key, "update", false) } : null;
      if (a.soulSt === "missing") a.restore = { picked: tick(a.key, "restore", true) };
      a.restoreOn = Boolean(a.restore?.picked || a.update?.picked);
      if (a.restoreOn && a.soulSt === "missing") bring(a.soulName, "add", a.id);
      if (a.update?.picked && a.soulSt === "differs") bring(a.soulName, "over", a.id);
    }
  }
  if (rules) {
    if (rules.st === "missing") { rules.picked = tick("rules:_herd", "restore", true); if (rules.picked) bring("_herd", "add", "rules"); }
    else if (rules.st === "differs") { rules.picked = tick("rules:_herd", "update", false); if (rules.picked) bring("_herd", "over", "rules"); }
  }

  // ---- compile to the planner's choices
  const choices = {};
  for (const a of agents) {
    if (!a.ex) {
      if (!a.add.checked) choices[a.key] = { action: "skip" };
      else if (chosen[a.key]?.ackSoul) choices[a.key] = { ackSoul: true };
    } else if (a.update?.picked && a.recordDiff) {
      choices[a.key] = { action: "overwrite", ...(chosen[a.key]?.ackEnv ? { ackEnv: true } : {}), ...(chosen[a.key]?.ackSoul ? { ackSoul: true } : {}) };
    }
  }
  for (const s of squads) {
    const st = squadState(s);
    if (st === "new" && !squadOn(s)) choices[s.key] = { action: "skip" };
    else if (st === "differs" && squadOn(s)) choices[s.key] = { action: "overwrite" };
  }
  for (const r of plan1.rows) {
    if (r.kind !== "soul" || r.action === "blocked") continue;
    if (r.action === "add" && !needAdd.has(r.id) && !needOver.has(r.id)) choices[r.key] = { action: "skip" };
    else if (r.action === "keep" && needOver.has(r.id)) choices[r.key] = { action: "overwrite" };
  }
  const plan = Object.keys(choices).length ? factoryPlan(cfg, factory, ctx, choices) : plan1;
  if (!plan.ok) return base({ ...meta, why: "The plan could not be made", errors: plan.errors.slice() });
  const p2 = new Map(plan.rows.map((r) => [r.key, r]));

  // ---- rows
  const details = {};
  const cover = (name, how, self) => (bringers[name] ?? []).filter((b) => b.how === how && b.id !== self).map((b) => b.id);
  const ackList = (r2, key) => {
    const out = [];
    const want = (kind) => (r2.pendingAck ?? []).includes(kind);
    if (want("env") || (r2.action === "overwrite" && r2.hasEnv && chosen[key]?.ackEnv === true)) out.push({ kind: "env", checked: !want("env"), label: `Keep the saved environment${r2.envNames?.length ? ` (${r2.envNames.join(", ")})` : ""} with the new command`, short: `keep ${r2.envNames?.length ? r2.envNames.join(", ") : "its saved environment"} with the new command` });
    const dropped = (r2.warnings ?? []).some((w) => w.code === "soul-dropped");
    if (want("soul") || (dropped && WRITE_ACTIONS.includes(r2.action) && chosen[key]?.ackSoul === true)) out.push({ kind: "soul", checked: !want("soul"), label: "Add it without instructions (the factory has none for it)", short: "add it without instructions (the factory has none)" });
    return out;
  };
  const warningsOf = (r2) => (r2.warnings ?? []).filter((w) => !FILTERED.has(w.code)).map((w) => w.text);
  const blockedRow = (h) => ({ key: h.key, kind: h.kind, id: h.id, name: h.id, state: "blocked", stateLabel: STATE_LABEL.blocked, reason: h.reason, parts: [], changes: [], comesAlong: [], warnings: [], acks: [], pendingAck: [], held: false });
  const groups = { blocked: hard.map(blockedRow), rules: [], fresh: [], missing: [], changed: [], sqNew: [], sqChanged: [] };
  const upToDate = { agents: [], squads: [], rules: false };
  const counts = { restore: new Set(), add: 0, update: 0 };

  for (const a of agents) {
    const r2 = p2.get(a.key);
    if (!r2) continue;
    if (r2.action === "blocked") { groups.blocked.push({ ...blockedRow({ key: a.key, kind: "agent", id: a.id, reason: reasonOf(r2.blocked) }), name: a.fa.name }); continue; }
    const it = r2.item ?? { command: a.fa.command, name: a.fa.name };
    const sharedWith = a.ex && a.soulName ? (cfg.agents ?? []).filter((x) => x.soul === a.soulName && x.id !== a.id).map((x) => x.id) : [];
    const changes = a.ex ? [...(a.recordDiff ? ["command"] : []), ...(a.soulSt === "differs" ? ["instructions"] : [])] : [];
    const state = !a.ex ? "new" : a.soulSt === "missing" ? "instructions-missing" : changes.length ? "update" : "up-to-date";
    if (state === "up-to-date") { upToDate.agents.push(a.id); continue; }
    const parts = [], comes = [];
    const soulFile = a.soulName ? fileOf(a.soulName) : "";
    if (!a.ex) {
      parts.push({ id: "add", label: "Add", checked: a.add.checked, picked: a.add.picked, default: true, locked: a.add.implied.length > 0, implied: a.add.implied.map((s) => `squad ${s}`) });
      if (a.add.implied.length) comes.push(`Needed by squad ${a.add.implied.join(", ")}`);
      if (a.add.checked) {
        counts.add++;
        if (a.soulSt === "missing") comes.push(`Its instructions (${soulFile})`);
        if (a.soulSt === "differs") { /* planner keeps the local file */ }
      }
    } else {
      if (a.restore) {
        const on = a.restoreOn;
        const by = on ? [] : cover(a.soulName, "add", a.id);
        parts.push({ id: "restore", label: "Restore instructions", checked: on, picked: a.restore.picked, default: true, locked: false, implied: [], coveredBy: by });
        if (on) { counts.restore.add(a.soulName); if (!a.restore.picked) comes.push(`Its instructions (${soulFile}) come with the update`); }
        else if (by.length) comes.push(`Its instructions (${soulFile}) come anyway with ${by.join(", ")}`);
      }
      if (a.update) {
        const by = a.update.picked ? [] : a.soulSt === "differs" ? cover(a.soulName, "over", a.id) : [];
        const what = changes.length === 2 ? "command and instructions" : changes[0] === "instructions" ? "instructions" : "command";
        parts.push({ id: "update", label: `Update ${what}`, checked: a.update.picked, picked: a.update.picked, default: false, locked: false, implied: [], coveredBy: by });
        if (a.update.picked) counts.update++;
        else if (by.length) comes.push(`Its instructions (${soulFile}) are replaced anyway with ${by.join(", ")}`);
      }
    }
    const acks = ackList(r2, a.key);
    const lost = a.ex && a.soulSt === "differs";
    const row = {
      key: a.key, kind: "agent", id: a.id, name: r2.name || a.fa.name, state, stateLabel: STATE_LABEL[state], changes, parts, comesAlong: comes,
      warnings: warningsOf(r2), acks, pendingAck: Array.isArray(r2.pendingAck) ? r2.pendingAck.slice() : [], held: acks.some((x) => !x.checked),
      command: it.command, commandLine: oneLine(it.command), soul: a.soulName ?? "", instructions: a.soulText ?? "",
      sharedWith, hasEnv: Boolean(r2.hasEnv), envNames: Array.isArray(r2.envNames) ? r2.envNames.slice() : [],
      ...(a.ex ? { localCommand: a.ex.command, extra: a.ex.instructions ?? "", localInstructions: textOf(localTexts, a.ex.soul) } : {}),
      ...(lost ? { warning: `Replaces your edits to ${soulFile}.${sharedWith.length ? ` Also used by ${sharedWith.join(", ")}.` : ""}${legacy.has(a.soulName) ? ` ${LEGACY_NOTE}` : ""}`, ...(legacy.has(a.soulName) ? { legacyInstructions: true } : {}) } : {}),
    };
    if (!a.ex && a.soulSt === "differs") {
      // The file that will run is yours: it is shown apart from the factory's text (which is not used).
      row.usesLocalInstructions = true;
      row.localInstructions = textOf(localTexts, a.soulName);
      row.warnings.push(`Your ${soulFile} differs from the factory's; yours is used`);
    }
    (state === "new" ? groups.fresh : state === "instructions-missing" ? groups.missing : groups.changed).push(row);
    details[a.key] = {
      key: a.key, kind: "agent", id: a.id,
      local: a.ex ? { name: a.ex.name, soul: a.ex.soul ?? "", command: a.ex.command, instructions: a.ex.instructions ?? "", soulText: textOf(localTexts, a.ex.soul), version: a.ex.version }
        : a.soulSt === "differs" ? { soul: a.soulName, soulText: textOf(localTexts, a.soulName) } : null, // a new agent: only the file that will run
      incoming: { name: it.name, soul: a.soulName ?? "", command: it.command, instructions: "", soulText: a.soulText ?? "", version: a.fa.version ?? 1 },
    };
  }

  if (rules) {
    const r2 = p2.get("soul:_herd");
    const state = rules.st === "same" ? "up-to-date" : rules.st === "missing" ? "instructions-missing" : "update";
    if (state === "up-to-date") upToDate.rules = true;
    else if (r2) {
      const partId = rules.st === "missing" ? "restore" : "update";
      if (rules.picked) (partId === "restore" ? counts.restore.add("_herd") : counts.update++);
      groups.rules.push({
        key: "rules:_herd", kind: "rules", id: "_herd", name: "Shared rules", label: "Shared rules", note: RULES_NOTE, state, stateLabel: RULES_LABEL[state], changes: state === "update" ? ["instructions"] : [],
        parts: [{ id: partId, label: partId === "restore" ? "Restore shared rules" : "Replace shared rules", checked: rules.picked, picked: rules.picked, default: partId === "restore", locked: false, implied: [] }],
        comesAlong: [], warnings: [], acks: [], pendingAck: [], held: false, instructions: rulesText, localInstructions: textOf(localTexts, "_herd"),
        ...(state === "update" ? { warning: `Replaces your edits to the shared rules. Every agent reads them (${plural((cfg.agents ?? []).length, "agent")} here).${legacy.has("_herd") ? ` ${LEGACY_NOTE}` : ""}`, ...(legacy.has("_herd") ? { legacyInstructions: true } : {}) } : {}),
      });
      details["rules:_herd"] = { key: "rules:_herd", kind: "rules", id: "_herd", local: own(localTexts, "_herd") ? { name: "_herd", soulText: localTexts._herd } : null, incoming: { name: "_herd", soulText: rulesText } };
    }
  }

  for (const s of squads) {
    const r2 = p2.get(s.key);
    if (!r2) continue;
    if (r2.action === "blocked") { groups.blocked.push({ ...blockedRow({ key: s.key, kind: "squad", id: s.id, reason: reasonOf(r2.blocked) }), name: s.fs.name }); continue; }
    const st = squadState(s);
    if (st === "same") { upToDate.squads.push(s.id); continue; }
    const it = r2.item ?? { leader: s.fs.leader, members: s.fs.members };
    const on = squadOn(s), partId = st === "new" ? "add" : "update";
    if (on) (partId === "add" ? counts.add++ : counts.update++);
    const bringsAgents = on ? s.refs.filter((id) => agents.some((a) => a.id === id && !a.ex)) : [];
    const row = {
      key: s.key, kind: "squad", id: s.id, name: r2.name || s.fs.name, state: st === "new" ? "new" : "update", stateLabel: st === "new" ? "New squad" : "Update available", changes: st === "new" ? [] : ["squad"],
      parts: [{ id: partId, label: partId === "add" ? "Add" : "Update squad", checked: on, picked: on, default: partId === "add", locked: false, implied: [] }],
      comesAlong: bringsAgents.map((id) => `New agent ${id} and its instructions`), warnings: warningsOf(r2), acks: [], pendingAck: [], held: false,
      leader: it.leader, members: it.members.map((m) => ({ agent: m.agent, role: m.role })), uses: s.refs,
      ...(r2.clashes ? { clashes: r2.clashes.map((c) => ({ agent: c.agent, localCommand: c.localCommand, incomingCommand: c.incomingCommand })) } : {}),
    };
    (st === "new" ? groups.sqNew : groups.sqChanged).push(row);
    const ex = s.ex;
    details[s.key] = {
      key: s.key, kind: "squad", id: s.id,
      local: ex ? { name: ex.name, leader: ex.leader, members: ex.members.map((m) => ({ agent: m.agent, role: m.role })), version: ex.version } : null,
      incoming: { name: it.name, leader: it.leader, members: row.members },
    };
  }

  const rows = [...groups.blocked, ...groups.rules, ...groups.fresh, ...groups.missing, ...groups.changed, ...groups.sqNew, ...groups.sqChanged];
  const held = rows.filter((r) => r.held), blockedRows = rows.filter((r) => r.state === "blocked");
  const writes = plan.rows.filter((r) => WRITE_ACTIONS.includes(r.action) && !(r.pendingAck ?? []).length).length;
  const changed = rows.filter((r) => r.state === "update");
  const shownNames = (list) => list.slice(0, 3).map((r) => r.name || r.id || "?").join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
  let reason = "";
  if (snapshot.stale === true) reason = "The factory is offline: this is the last copy that was fetched. Refresh before importing.";
  else if (held.length) reason = held.length === 1 ? `Tick the confirmation above for ${shownNames(held)} to continue.` : `Tick the ${held.length} confirmations above (${shownNames(held)}) to continue.`;
  else if (blockedRows.length) reason = `${plural(blockedRows.length, "row")} blocked (${shownNames(blockedRows)}): a blocked row stops the whole plan. Fix the factory, then refresh.`;
  else if (writes === 0) reason = rows.length ? "Nothing is ticked: tick at least one row." : "Everything is up to date.";
  // One checkbox per agent and kind, for the fixed footer: the person ticks it where the button is, not in a row off screen. Never ticked by "Update all".
  const confirmations = rows.flatMap((r) => (r.acks ?? []).map((a) => ({ key: r.key, name: r.name || r.id || "?", kind: a.kind, checked: a.checked, label: `${r.name || r.id || "?"}: ${a.short ?? a.label}` })));
  const updRows = rows.filter((r) => r.parts.some((p) => p.id === "update"));
  const label = importLabel({ restore: counts.restore.size, add: counts.add, update: counts.update });
  const countsOut = {
    agents: parsed.count.agents, squads: parsed.count.squads,
    newItems: rows.filter((r) => r.state === "new" || r.state === "instructions-missing").length, updates: counts.update,
    held: held.length, differs: changed.length, skip: upToDate.agents.length + upToDate.squads.length + (upToDate.rules ? 1 : 0), blocked: blockedRows.length,
  };
  const upLine = [upToDate.agents.length ? plural(upToDate.agents.length, "agent") : "", upToDate.squads.length ? plural(upToDate.squads.length, "squad") : "", upToDate.rules ? "the shared rules" : ""].filter(Boolean);
  upToDate.line = upLine.length ? `${upLine.join(", ")} up to date` : "";
  upToDate.count = countsOut.skip;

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

  const header = headerOf(source, commit);
  const view = {
    ok: true, errors: [], stale: snapshot.stale === true, rows, upToDate: upToDate.count ? upToDate : null,
    updateAll: { available: updRows.length, on: updRows.length > 0 && updRows.every((r) => r.parts.find((p) => p.id === "update").checked) },
    counts: countsOut, buttonLabel: label, footer: { label, reason, confirmations }, canImport: reason === "", why: reason, token, picks: chosen, commit, fullCommit: commit, url, source,
    header, safety: WORDING.safety, text: `${header}\n${WORDING.safety}`, cancelLabel: WORDING.cancel,
  };
  hide(view, "plan", plan);
  hide(view, "details", details);
  return view;
}

// "Update all": tick every update the view offers (agents, shared rules, squads), or clear those ticks. Other ticks stay as they are.
export function setAllUpdates(picks, view, on) {
  const out = {};
  for (const [k, v] of Object.entries(isObj(picks) ? picks : {})) out[k] = { ...v };
  for (const r of view?.rows ?? []) if (r.parts?.some((p) => p.id === "update")) out[r.key] = { ...(out[r.key] ?? {}), update: on === true };
  return out;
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
// A soul file the run wrote (created or replaced) now holds the incoming text, so its row reads "skip": it counts as the write that was confirmed.
const soulWritten = (r, mine) => (r.kind === "soul" && (r.action === "overwrite" || (r.action === "skip" && mine.includes(r.id))) ? "add" : r.action);
export function sameConfirmedPlan(reviewed, fresh, created = []) {
  if (!isObj(reviewed) || !isObj(fresh) || !reviewed.plan || !fresh.plan || fresh.ok !== true || fresh.stale || fresh.counts.blocked) return false;
  if (created.length === 0 && reviewed.token !== fresh.token) return false;
  const sig = (v, mine) => ({
    commit: v.commit, url: v.url, picks: v.picks,
    rows: v.plan.rows.map((r) => [r.key, r.kind, soulWritten(r, mine), r.item ?? null, r.blocked ?? []]),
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
