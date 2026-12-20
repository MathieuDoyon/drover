// The Projects page (T-MXTPTG5M3YS): the table rows, the header text, the Show filter and the queue switch. Pure: no host, no clock (callers pass `now`).
import { repoOf, setQueue, queueOn } from "./store.js";
import { slotSnapshot, slotsOf, droverOf } from "./runs.js";
import { setQueueWake } from "./wake.js";

export const QUEUE_NOTE = "Queue is off by default: a Drover picks up nothing until you turn it on for a project.";
export const SHOW_ACTIVE = "active";
export const SHOW_ALL = "all";
const DAY = 86400000;

export const shortPath = (p, home) => (home && (p === home || p.startsWith(`${home}/`)) ? `~${p.slice(home.length)}` : p);

// One row per project, in list order. A card is open while it is not Done and not archived. An active run is one that holds a slot
// (a live terminal, its card not parked in Review or Blocked). A release squad shows its name, or its id when this machine lacks it.
export function projectRows({ projects, tasks, runs, live, alive, squads = [], home = "" }) {
  const snap = slotSnapshot(runs, tasks, live, alive);
  const squadName = (id) => { const s = squads.find((q) => q.id === id); return s?.name || id; };
  return projects.map((p) => {
    const repo = repoOf({ project: p.id }, [p]);
    return {
      id: p.id, name: p.name, created: p.created ?? 0,
      repo: repo ? shortPath(repo, home) : "—",
      branch: p.branch || "main",
      queue: p.queue === true,
      squad: p.release_squad ? squadName(p.release_squad) : "—",
      open: tasks.filter((t) => t.project === p.id && !t.archived && t.column !== "done").length,
      active: slotsOf(snap, p.id).active,
    };
  });
}

export const headerText = (projects) => `${projects.length} project${projects.length === 1 ? "" : "s"} · queue on in ${projects.filter((p) => p.queue === true).length}`;

// "active" hides a project with no open card, no active run, queue off, and older than a day (a new project never vanishes right after it is added).
export const showRows = (rows, show, now) =>
  show === SHOW_ALL ? rows : rows.filter((r) => r.open > 0 || r.active > 0 || r.queue || now - r.created < DAY);

// The queue switch, the same effect as `drover queue on|off <project>`: the flag on the project, and the Queue wakeup of the project's live
// Drover enabled or disabled (never a second one). noWake: turned on, a live Drover, and it has no Queue wakeup to enable: tell it to create one.
export function queueSwitch({ projects, wakes, runs, alive }, projectId, on) {
  const r = setQueue(projects, projectId, on);
  if (r.error) return { error: r.error };
  const drover = droverOf(runs, projectId, alive);
  const next = drover ? setQueueWake(wakes, drover, on) : wakes;
  const noWake = Boolean(drover) && on && !wakes.some((w) => w.target === drover && String(w.text).trim() === "Queue");
  return { projects: r.projects, project: r.project, wakes: next, drover, noWake, on: queueOn(r.projects, projectId) };
}
