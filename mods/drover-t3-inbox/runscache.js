// Runs screen cache (T-MWO2HFSB34T). Pure and memory-only like needs.js: no I/O, no globals. refresh() derives EVERYTHING the Runs screen draws (live status,
// slot snapshot and lines, status/waiting per run, the squad member rows, the live run line, the resume state of ended runs) and runs OUTSIDE render
// (init, a 1 s timer, after the screen's own saves); get() only returns the stored value. Each refresh stores a NEW value; refresh() returns true when
// what the screen shows really changed (the minute and the stale flag of a line are part of that, so an idle screen repaints once a minute, not each second).
import { liveStatuses, runStatus, runTitle, slotSnapshot, slotLine, lineageOf, squadRows } from "./runs.js";
import { lineOf, lineLabel } from "./runline.js";
import { age } from "./sources.js";
import { buildRunsView } from "./runsview.js";
import { buildRunsPage } from "./runspage.js";

const NO_PAGE = Object.freeze({ header: "0 active · 0 need you", chip: "", strip: { count: 0, cards: [], more: 0 }, rows: [], endedMore: 0, empty: "none" });
const NO_MODEL = Object.freeze({ chips: [], strip: [], more: 0, rows: [], empty: "none", ended: { count: 0, open: false, query: "", matches: 0, shown: [] } });
const EMPTY = Object.freeze({ all: [], active: [], slotLines: [], slotChips: [], endedCount: 0, limit: 0, alive: new Set(), at: 0, model: NO_MODEL, page: NO_PAGE });

const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const strOrNull = (v) => (typeof v === "string" && v ? v : null);
function sanitizeRun(r) {
  if (!isObj(r) || typeof r.id !== "string" || !r.id) return null;
  const rawTerms = Array.isArray(r.terminals) ? r.terminals : [];
  const termsClean = Array.isArray(r.terminals) && rawTerms.every((m) => isObj(m) && typeof m.address === "string" && (m.name == null || typeof m.name === "string"));
  const fieldsClean = (r.name == null || typeof r.name === "string") && (r.title == null || typeof r.title === "string") &&
    (r.task == null || typeof r.task === "string") && (r.project == null || typeof r.project === "string") &&
    (r.space == null || typeof r.space === "string") && (r.worktree == null || isObj(r.worktree)) &&
    (r.started == null || Number.isFinite(r.started)) && (r.ended == null || Number.isFinite(r.ended));
  if (termsClean && fieldsClean) return r;
  const terminals = rawTerms.filter((m) => isObj(m) && typeof m.address === "string")
    .map((m) => (m.name == null || typeof m.name === "string" ? m : { ...m, name: String(m.name) }));
  return {
    ...r,
    terminals,
    name: strOrNull(r.name),
    title: strOrNull(r.title),
    task: strOrNull(r.task),
    project: strOrNull(r.project),
    space: strOrNull(r.space),
    worktree: isObj(r.worktree) ? r.worktree : null,
    started: Number.isFinite(r.started) ? r.started : null,
    ended: Number.isFinite(r.ended) ? r.ended : null,
  };
}

// read() returns { runs, tasks, projects, agents, terminals, resumeOf? }. resumeOf(runId) -> { state, can } is asked for ENDED runs only, and only when given
// (the screen offers it while ended runs are shown: it reads a few shared keys per run).
// opts() -> { showEnded, query, stripAll }: the screen's own view state. The view model (runsview.js) is derived here, with the rest, never in render.
export function createRunsCache({ read, now = () => Date.now(), opts = () => ({}) }) {
  let value = { ...EMPTY };
  let sig = "";
  return {
    get: () => value,
    signature: () => sig,
    refresh() {
      const raw = read() ?? {};
      const runs = (Array.isArray(raw.runs) ? raw.runs : []).map(sanitizeRun).filter(Boolean);
      const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).filter((x) => isObj(x) && typeof x.id === "string" && x.id);
      const projects = (Array.isArray(raw.projects) ? raw.projects : []).filter((p) => isObj(p) && typeof p.id === "string" && p.id);
      const agents = (Array.isArray(raw.agents) ? raw.agents : []).filter((a) => isObj(a) && typeof a.address === "string");
      const terminals = (Array.isArray(raw.terminals) ? raw.terminals : []).filter((x) => isObj(x) && typeof x.address === "string");
      const resumeOf = typeof raw.resumeOf === "function" ? raw.resumeOf : null;
      const t = now();
      const live = liveStatuses(agents, terminals);
      const alive = new Set(terminals.map((x) => x.address));
      const byTask = new Map(tasks.map((x) => [x.id, x]));
      const projectNames = new Map(projects.map((p) => [p.id, typeof p.name === "string" ? p.name : ""]));
      const snap = slotSnapshot(runs, tasks, live, alive);
      const slotLines = projects.map((p) => slotLine(snap.byProject.get(p.id), snap.limit, typeof p.name === "string" ? p.name : "")).filter(Boolean);
      // The same numbers as the lines, as data for the screen's chips (a project with no run has no chip, like it has no line).
      const slotChips = projects.filter((p) => slotLine(snap.byProject.get(p.id), snap.limit, typeof p.name === "string" ? p.name : "")).map((p) => { const name = typeof p.name === "string" ? p.name : ""; const b = snap.byProject.get(p.id); return { name, active: b.active, waiting: b.waiting, limit: snap.limit, text: slotLine(b, snap.limit, name) }; });
      const all = [];
      for (const r of runs) {
        try {
          const status = runStatus(r, live, alive);
          const task = byTask.get(r.task);
          const safeTask = task ? { column: typeof task.column === "string" ? task.column : "", title: typeof task.title === "string" ? task.title : "" } : null;
          const line = lineOf(r, status, t);
          let resume = null;
          if (status === "ended" && resumeOf) {
            try { resume = resumeOf(r.id); } catch { resume = null; }
          }
          all.push({ r, status, projectName: projectNames.get(r.project) ?? null, waiting: snap.waitingRunIds.has(r.id), task: safeTask, title: runTitle(r, safeTask), startedText: age(r.started, t),
            rows: squadRows(lineageOf(r, runs, live, alive, t)), line, lineText: lineLabel(line), resume });
        } catch { /* quarantine malformed run entry */ }
      }
      // Both display lists are chosen here: the screen picks `all` (Show ended) or `active` (the default) and only formats it.
      const active = all.filter((x) => x.status !== "ended");
      const o = opts() ?? {};
      const next = { all, active, slotLines, slotChips, endedCount: all.length - active.length, limit: snap.limit, alive, at: t };
      next.model = buildRunsView(next, o);
      next.page = buildRunsPage(next, { show: o.show, query: o.query, stripAll: o.stripAll, now: t }); // the Runs page (runspage.js)
      // What the screen draws, as text. The rows' raw durationMs (it moves every second) is left out; their durationText is minute-granular, so a running duration changes the result once a minute.
      const nextSig = JSON.stringify([o.show ?? "today", next.page.rows.map((x) => x.started), o.showEnded ?? false, o.query ?? "", o.stripAll ?? false, slotLines, all.map((e) => [e.r.id, e.r.name, e.r.space, e.r.worktree?.path, e.r.worktree?.branch, e.projectName, e.status, e.waiting, e.task, e.title, e.startedText, e.lineText, e.line?.stale ?? null, e.resume, e.rows.map(({ durationMs: _d, ...m }) => m)])]);
      const changed = nextSig !== sig;
      value = next;
      sig = nextSig;
      return changed;
    },
  };
}
