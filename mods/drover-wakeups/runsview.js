// The Runs screen's view model (S9, T-MXI218ZUUBJ). Pure and memory-only like runscache.js: no I/O, no globals, no host. It takes the cache view
// (runscache.js get()) and returns what the screen draws: the attention strip (blocked and stopped runs), the table of the other runs, the
// "+N more" count, the slot chips and the ended list. render() only formats it.
import { runBadge, openCommand } from "./runs.js";

export const STRIP_MAX = 6; // 2 rows of 3 cards; the rest stay one click away ("+N more") and lead the table meanwhile
export const ENDED_SHOWN = 30; // an ended run list longer than this is cut: the search narrows it
export const LABEL = { blocked: "Needs you", working: "Working", stopped: "Stopped: check the result", ended: "Ended" };
const RANK = { blocked: 0, stopped: 1, working: 2 };

// The member a card's primary button focuses: a blocked member, else the leader, else the first member that still has a terminal. Null: none left.
export function focusTarget(rows) {
  const live = rows.filter((m) => m.focusable);
  const m = live.find((x) => x.status === "blocked" && x.role !== "coordinator") ?? live.find((x) => x.leader) ?? live.find((x) => x.role !== "coordinator") ?? null;
  return m ? { address: m.address, name: m.name, role: m.role, command: openCommand(m) } : null;
}

const summary = (rows) => {
  const n = {};
  for (const m of rows) if (m.role !== "coordinator") n[m.status] = (n[m.status] ?? 0) + 1;
  return Object.entries(n).map(([k, v]) => `${v} ${k}`).join(" · ");
};

// An entry of the cache plus what the screen needs. attention: Needs you and Stopped, whatever the card's column (a run parked in Review keeps them).
function decorate(e) {
  const attention = e.status === "blocked" || e.status === "stopped";
  const members = e.rows.filter((m) => m.role !== "coordinator");
  return { ...e, attention, badge: runBadge(e.waiting && !attention, LABEL[e.status]), focus: focusTarget(e.rows),
    flags: { deleted: !e.task, noLeader: !(e.r.terminals ?? []).some((t) => t.role === "leader"), machine: e.r.machine ?? null },
    copyPath: e.r.worktree?.path ?? null,
    dots: members.map((m) => ({ address: m.address, name: m.name, status: m.status })), summary: summary(e.rows) };
}

const rank = (x) => (x.attention ? RANK[x.status] : x.waiting ? 3 : RANK.working);
// Attention first, then working, then waiting; newest first inside a group.
const byUrgency = (a, b) => rank(a) - rank(b) || (b.r.started ?? 0) - (a.r.started ?? 0);

// v: runscache get(). opts: { showEnded, query, stripAll }.
export function buildRunsView(v, { showEnded = false, query = "", stripAll = false } = {}) {
  const live = v.active.map(decorate).sort(byUrgency);
  const attention = live.filter((x) => x.attention);
  const cut = stripAll ? attention.length : STRIP_MAX;
  const strip = attention.slice(0, cut);
  const rows = [...attention.slice(cut), ...live.filter((x) => !x.attention)];
  const q = query.trim().toLowerCase();
  const endedAll = showEnded ? v.all.filter((x) => x.status === "ended").map(decorate).sort((a, b) => (b.r.ended ?? 0) - (a.r.ended ?? 0) || (b.r.started ?? 0) - (a.r.started ?? 0)) : [];
  const matched = q ? endedAll.filter((x) => `${x.r.id} ${x.title} ${x.r.name ?? ""}`.toLowerCase().includes(q)) : endedAll;
  return { chips: v.slotChips, strip, more: attention.length - strip.length, rows, empty: v.active.length ? null : v.all.length ? "no-active" : "none",
    ended: { count: v.endedCount, open: showEnded, query, matches: matched.length, shown: matched.slice(0, ENDED_SHOWN) } };
}
