// Canonical copy lives in mods/_lib. Pure (T-MXTPTGVHH55, NY1): the model of the Needs-you rows. No I/O, no globals; `now` is passed in.
// An item is { key, kind: "agent"|"card"|"wake", state: "blocked"|"working"|"idle"|"done"|"need", turn, since, settled, snoozed }
// ("need": a card or a failed wakeup that waits for you; it sorts with the blocked agents, but Snooze may hide it):
//  - agent: state from the live status, turn = the terminal's turn count, settled/snoozed read from its labels (`settled=<ms>:<turn>`, `snoozed=<ms>`).
//  - card / wake: the same two strings live in a shared map { key: { settled, snoozed } }; turn = the card's change counter (a wake: its time).
// Settle means "done until new work": the item returns on a HIGHER turn, never by time. Snooze hides it only while it does not need you.
export const SETTLED_LABEL = "settled", SNOOZED_LABEL = "snoozed", SEEN_LABEL = "herdr.seen";
// The terminal label that names a Drover-launched session. Drover writes only SESSION_LABEL: the revive.* namespace belongs to the Revive mod,
// whose dialog breaks on a record it did not write. REVIVE_SESSION_LABEL is read only, as a permanent lookup fallback (Revive labels its own terminals).
export const SESSION_LABEL = "drover.session", REVIVE_SESSION_LABEL = "revive.session";
export const INBOX_KEY = "drover.needs.inbox"; // the shared map of the cards, asks and failed wakeups
export const FIRST = 10, MORE = 25; // the Settled shelf: first 10, then 25 more per step
const HOUR = 3600000;

export const formatSettled = (at, turn) => `${at}:${turn}`;
export function parseSettled(v) {
  const m = typeof v === "string" ? /^(\d+):(\d+)$/.exec(v) : null;
  const at = m ? Number(m[1]) : NaN, turn = m ? Number(m[2]) : NaN;
  return Number.isSafeInteger(at) && Number.isSafeInteger(turn) ? { at, turn } : null;
}
export const formatSnoozed = (at) => String(at);
export function parseSnoozed(v) {
  const n = typeof v === "string" && /^[1-9]\d*$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) ? n : null;
}
// `src` is a terminal's labels or one entry of the shared map. Anything else reads as empty.
export function stateOf(src) {
  const o = src && typeof src === "object" && !Array.isArray(src) ? src : {};
  return { settled: parseSettled(o[SETTLED_LABEL]), snoozed: parseSnoozed(o[SNOOZED_LABEL]) };
}

const busy = (item) => item.state === "working" || item.state === "blocked";
export const isSettled = (settled, item) => Boolean(settled) && !busy(item) && item.turn <= settled.turn;
export const isSnoozeHidden = (snoozed, item, now) => snoozed != null && snoozed > now && item.state !== "blocked";
export const isWoke = (snoozed, item, now) => snoozed != null && snoozed <= now;

// Active: needs-you first, then the newest change; Working: the longest run first; Snoozed: soonest wake first; Settled: newest first.
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
export function sectionsOf(items, now, { settledSteps = 0 } = {}) {
  const active = [], working = [], snoozed = [], settled = [];
  for (const it of items) {
    if (isSettled(it.settled, it)) settled.push(it);
    else if (isSnoozeHidden(it.snoozed, it, now)) snoozed.push(it);
    else if (it.state === "working") working.push(it);
    else active.push({ ...it, woke: isWoke(it.snoozed, it, now) });
  }
  const need = (x) => (x.state === "blocked" || x.state === "need" ? 0 : 1);
  active.sort((a, b) => need(a) - need(b) || (b.since ?? 0) - (a.since ?? 0) || byKey(a, b));
  working.sort((a, b) => (a.since ?? 0) - (b.since ?? 0) || byKey(a, b));
  snoozed.sort((a, b) => a.snoozed - b.snoozed || byKey(a, b));
  settled.sort((a, b) => b.settled.at - a.settled.at || byKey(a, b));
  const shown = FIRST + MORE * Math.max(0, settledSteps | 0);
  return { active, working, snoozed, settled: { rows: settled.slice(0, shown), total: settled.length, more: Math.min(MORE, Math.max(0, settled.length - shown)) } };
}

// A patch is { settled?, snoozed?, seen? } of strings; "" removes a label. null = the action is refused for this item.
export const settlePatch = (item, now) => (busy(item) ? null : { settled: formatSettled(now, item.turn), snoozed: "" });
export const snoozePatch = (item, at, now) => (!Number.isFinite(at) || at <= now || item.state === "blocked" ? null : { snoozed: formatSnoozed(at) });
export const unsettlePatch = () => ({ settled: "", snoozed: "" });
// Herdr's own marker: herdr.seen = turn - 1 shows the agent as unread (Done) again. Only an idle or done agent that has had a turn.
export const markUnreadPatch = (item) => (item.kind === "agent" && (item.state === "idle" || item.state === "done") && item.turn > 0
  ? { seen: String(item.turn - 1), settled: "", snoozed: "" } : null);

// The shared map takes only settled and snoozed ("seen" is Herdr's, written on the terminal). An emptied entry goes.
export function applyPatchToMap(map, key, patch) {
  const m = map && typeof map === "object" && !Array.isArray(map) ? map : {};
  const entry = { ...(m[key] && typeof m[key] === "object" ? m[key] : {}) };
  for (const k of [SETTLED_LABEL, SNOOZED_LABEL]) {
    if (!(k in patch)) continue;
    if (patch[k] === "") delete entry[k];
    else entry[k] = patch[k];
  }
  const { [key]: _old, ...rest } = m;
  return Object.keys(entry).length ? { ...rest, [key]: entry } : rest;
}
// A settlement is never expired by age: it stays until new work (the row returns by its turn) or Unsettle, and a map read that is empty or partial for a moment must
// not lose it either. Only what carries no meaning goes: an entry with no valid marker, and a snooze that woke more than 30 days ago (with no settlement beside it).
export const INBOX_TTL = 30 * 86400000;
export function pruneMap(map, now) {
  const m = map && typeof map === "object" && !Array.isArray(map) ? map : {};
  const keep = Object.entries(m).filter(([, e]) => { const s = stateOf(e); return s.settled != null || (s.snoozed != null && s.snoozed > now - INBOX_TTL); });
  return keep.length === Object.keys(m).length ? m : Object.fromEntries(keep);
}

// The Snooze menu: In 1 h, In 3 h, This evening (18:00), Tomorrow 09:00, Next week (Monday 09:00). A time that has passed is left out.
export function SNOOZE_PRESETS(now) {
  const d = new Date(now), at = (days, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, 0, 0, 0).getTime();
  const toMonday = ((8 - d.getDay()) % 7) || 7;
  return [
    { label: "In 1 h", at: now + HOUR }, { label: "In 3 h", at: now + 3 * HOUR }, { label: "This evening", at: at(0, 18) },
    { label: "Tomorrow 09:00", at: at(1, 9) }, { label: "Next week", at: at(toMonday, 9) },
  ].filter((p) => p.at > now);
}

// "5m", "3h", "2d": how long ago, for the state word of a row. No time: "".
export function agoOf(since, now) {
  if (!Number.isFinite(since) || since <= 0) return "";
  const m = Math.max(0, Math.floor((now - since) / 60000));
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
