// The Wakeups page (T-MXTPTG5M3YS): header text, the Show modes and the table rows the artboard draws. Pure: no host, no clock (callers pass `now`).
import { isOpen, wakeOrder, wakeName, summary, every } from "./wake.js";

export const SHOW_MODES = ["open", "ended", "all"];
const LABELS = { open: "on + off", ended: "ended", all: "all" };
export const showLabel = (m) => LABELS[m] ?? LABELS.open;
export const nextShow = (m) => SHOW_MODES[(SHOW_MODES.indexOf(m) + 1) % SHOW_MODES.length] ?? "open";
export const EMPTY_TEXT = { none: "No wakeups yet. Press + New wakeup or ask an agent to run `drover wake`.", "no-rows": "Nothing in this view. Click the Show chip to see more." };

const pad = (n) => String(n).padStart(2, "0");
const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const day = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

// "in 8 min" under an hour, "17:30" later today, "tomorrow 09:00", else "2026-12-25 09:00"; "now" when it is due.
export function whenText(due, now) {
  if (due <= now) return "now";
  const m = Math.ceil((due - now) / 60000);
  if (m < 60) return `in ${m} min`;
  const d = new Date(due), gap = Math.round((day(due) - day(now)) / 86400000);
  if (gap === 0) return clock(d);
  if (gap === 1) return `tomorrow ${clock(d)}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock(d)}`;
}

export function nextText(w, now) {
  if (w.status === "sending") return "sending";
  if (w.status !== "scheduled") return "—";
  return w.enabled === false ? "paused" : whenText(w.due, now);
}

export function lastText(w) {
  if (w.status === "sent") return "ok";
  if (w.status === "expired" || w.status === "failed" || w.status === "cancelled") return w.status;
  return (w.count ?? 0) > 0 ? "ok" : "—";
}

export const scheduleText = (w) => (w.sched ? summary(w) : w.every ? `every ${every(w.every)}` : "once");

export function targetText(w, info) {
  if (info?.task) return info.task.id;
  if (info?.address && info.name) return `${info.name} (${info.address})`;
  return info?.address ?? w.target;
}

export function wakesHeader(list, now) {
  const open = list.filter(isOpen);
  const on = open.filter((w) => w.enabled !== false), off = open.length - on.length;
  const due = on.filter((w) => w.status === "scheduled").map((w) => w.due);
  const parts = [`${on.length} on`, `${off} off`];
  if (due.length) {
    const t = whenText(Math.min(...due), now);
    parts.push(/^\d\d:\d\d$/.test(t) ? `next at ${t}` : `next ${t}`);
  }
  return parts.join(" · ");
}

// list: every wakeup. o: { show, now, infoOf(w) -> { task, address, name } }.
export function buildWakesPage(list, { show = "open", now = Date.now(), infoOf } = {}) {
  const shown = list.filter((w) => show === "all" || (show === "open") === isOpen(w)).sort(wakeOrder);
  const rows = shown.map((w) => ({
    id: w.id, message: wakeName(w), target: targetText(w, infoOf?.(w)), schedule: scheduleText(w), next: nextText(w, now), last: lastText(w),
    on: w.status === "scheduled" && w.enabled !== false, canToggle: w.status === "scheduled", w,
  }));
  return { header: wakesHeader(list, now), chip: `Show: ${showLabel(show)}${show === "all" ? "" : " ×"}`, rows, empty: rows.length ? null : list.length ? "no-rows" : "none" };
}
