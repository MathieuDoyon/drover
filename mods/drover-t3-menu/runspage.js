// The Runs page (T-MXTPTG5M3YS): header text, the Show modes, the Needs you cards and the table rows the artboard draws. Pure: no host, no clock (callers pass `now`).
import { decorate, byUrgency, STRIP_MAX, ENDED_SHOWN } from "./runsview.js";

export const SHOW_MODES = ["today", "active", "all"];
const LABELS = { today: "active + ended today", active: "active only", all: "active + all ended" };
export const showLabel = (m) => LABELS[m] ?? LABELS.today;
export const nextShow = (m) => SHOW_MODES[(SHOW_MODES.indexOf(m) + 1) % SHOW_MODES.length] ?? "today";
export const EMPTY_TEXT = { none: "No runs yet. Press ▶ on a task.", "no-rows": "No runs to show. Click the Show chip to see more." };

export const runsHeader = (active, needs) => `${active} active · ${needs} need you`;

const pad = (n) => String(n).padStart(2, "0");
export const clockText = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export function fmtDur(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return r ? `${h}h ${r}m` : `${h}h`;
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? `${d}d ${hh}h` : `${d}d`;
}
// "16:47 · 12m": the clock time of the start and the run's duration (it stops at the end of an ended run).
export const startedText = (started, ended, now) => (Number.isFinite(started) ? `${clockText(started)} · ${fmtDur((ended ?? now) - started)}` : "—");

const stateOf = (e) => (e.status === "ended" ? "ended" : e.status === "blocked" ? "asks" : e.status === "stopped" ? "stopped" : e.waiting ? "waiting" : "working");
// The card title without the task id prefix that runTitle adds (the artboard shows the id in its own cell).
const titleOf = (e) => e.task?.title ?? e.r.title ?? e.title;
const squadOf = (e) => e.r.name || e.r.runner?.id || "—";

function rowOf(e, now) {
  const state = stateOf(e);
  return { id: e.r.id, taskId: e.r.task ?? null, task: titleOf(e), squad: squadOf(e), state, tone: state, line: e.lineText || "", started: startedText(e.r.started, e.status === "ended" ? e.r.ended : null, now), e };
}

// v: the runs cache view (runscache.js get()). o: { show, query, stripAll, now }.
export function buildRunsPage(v, { show = "today", query = "", stripAll = false, now = Date.now() } = {}) {
  const live = v.active.map(decorate).sort(byUrgency);
  const attention = live.filter((x) => x.attention);
  const cut = stripAll ? attention.length : STRIP_MAX;
  const cards = attention.slice(0, cut).map((e) => ({
    id: e.r.id, head: `${e.r.id} · ${e.r.task ?? "—"}`, title: titleOf(e),
    sub: [squadOf(e), e.rows.find((m) => m.leader)?.name].filter(Boolean).join(" · "), space: e.r.space ?? null,
  }));
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  const q = query.trim().toLowerCase();
  const endedAll = show === "active" ? [] : v.all.filter((x) => x.status === "ended").map(decorate)
    .filter((x) => show === "all" || (x.r.ended ?? x.r.started ?? 0) >= d.getTime())
    .filter((x) => !q || `${x.r.id} ${titleOf(x)} ${squadOf(x)}`.toLowerCase().includes(q))
    .sort((a, b) => (b.r.ended ?? 0) - (a.r.ended ?? 0) || (b.r.started ?? 0) - (a.r.started ?? 0));
  const endedShown = show === "all" ? endedAll.slice(0, ENDED_SHOWN) : endedAll;
  const rows = [...live, ...endedShown].map((e) => rowOf(e, now));
  return {
    header: runsHeader(live.length, attention.length),
    chip: `Show: ${showLabel(show)}${show === "all" ? "" : " ×"}`,
    strip: { count: attention.length, cards, more: attention.length - cards.length },
    rows, endedMore: endedAll.length - endedShown.length,
    empty: rows.length ? null : v.all.length ? "no-rows" : "none",
  };
}
