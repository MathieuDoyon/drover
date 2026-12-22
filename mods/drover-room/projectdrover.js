// The Projects screen's Drover button for one project. Pure: the caller passes what it read once (runs, alive terminals, statuses), never a store.
// A Drover counts as live only through droverOf, the same test startGuard uses, so the button and the guard always agree:
// an ended run whose terminal is gone is "none" (Open), never a stale "Go".
import { droverOf, memberStatus, coordinatorName } from "./runs.js";
import { coordinatorRef } from "./coordinator.js";
import { repoOf } from "./store.js";
import { remoteOf } from "./remote.js";

const BUSY = new Set(["working", "blocked"]);

// c: { project, runs, alive: Set(address), live: Map(address -> status), launching: boolean, coordinator: resolveCoordinator result }
// -> { state: "missing"|"remote"|"live"|"opening"|"nocoordinator"|"norepo"|"none", dot: "live"|"idle"|"none", label, address, disabled, reason }
export function projectDroverState({ project, runs = [], alive = new Set(), live = new Map(), launching = false, coordinator } = {}) {
  const coord = coordinatorRef(coordinator);
  const open = `Open ${coord.name}`;
  const base = { dot: "none", address: null, disabled: false, reason: null };
  if (!project) return { ...base, state: "missing", label: open, disabled: true, reason: "This project no longer exists." };
  const remote = remoteOf([project], project.id);
  if (remote) return { ...base, state: "remote", label: open, disabled: true, reason: `${project.name} lives on ${remote.machine}: open its ${coord.name} there.` };
  const address = droverOf(runs, project.id, alive, coord);
  if (address) return { ...base, state: "live", address, dot: BUSY.has(memberStatus(address, live, alive)) ? "live" : "idle", label: `Go to ${coordinatorName(runs, address, coord.name)}` };
  if (launching) return { ...base, state: "opening", label: "Opening…", disabled: true };
  if (!coord.id) return { ...base, state: "nocoordinator", label: open, disabled: true, reason: coord.reason ?? "No Main coordinator agent is configured. Mark one in Agents." };
  if (!repoOf({ project: project.id }, [project])) return { ...base, state: "norepo", label: open, disabled: true, reason: `${project.name} has no repo path. Press Edit and add one.` };
  return { ...base, state: "none", label: open };
}

// Is any project served by a live coordinator? Tasks and Board show "No project Drover" when not.
export const anyProjectDrover = (runs, alive, coordinator) => runs.some((r) => r.project && droverOf(runs, r.project, alive, coordinator));
export const NO_DROVER_TEXT = "No project Drover. Open one in Projects.";

const slashless = (p) => {
  const s = typeof p === "string" ? p.replace(/\/+$/, "") : "";
  return s.startsWith("/") ? s || "/" : "";
};
const within = (path, root) => {
  path = slashless(path); root = slashless(root);
  return !!path && !!root && (path === root || path.startsWith(root + "/"));
};
const spaceOfPane = (spaces, pane) => pane ? spaces.find((sp) => sp?.tabs?.some((t) => t.id === pane.tab))?.id ?? null : null;

// The space a project worktree run belongs to. Pure: the caller passes the host snapshots it already read.
// Order: the explicitly reporting coordinator, the project's live coordinator, a space named after the project
// (created names are capped at 40, so the truncated form matches too), the still-standing recorded space of a
// same-project worktree run that shared its parent (explicit evidence: it is where the project's runs actually live,
// even renamed), repo evidence (the space folder or one of its panes — a heuristic, weaker than the explicit record),
// then the focused space when the caller offers it. The worktree is local: a space of another machine
// (machine set, never null) is never a parent, however well it matches.
export function parentSpace({ reportTo, project, repo, runs = [], alive = new Set(), spaces = [], panes = [], focused = null, coordinator } = {}) {
  const mine = spaces.filter((sp) => sp && !sp.machine);
  if (reportTo) {
    const at = spaceOfPane(mine, panes.find((p) => p.terminal === reportTo));
    if (at) return at;
  }
  if (project) {
    const address = droverOf(runs, project.id, alive instanceof Set ? alive : new Set(alive), coordinator);
    const own = address ? spaceOfPane(mine, panes.find((p) => p.terminal === address)) : null;
    if (own) return own;
    const norm = (s) => String(s ?? "").trim().toLowerCase();
    const full = norm(project.name), forms = new Set([full, norm(String(project.name ?? "").slice(0, 40))]);
    const named = full ? mine.find((sp) => forms.has(norm(sp?.name)))?.id ?? null : null;
    if (named) return named;
    // Below the exact name, above the repo heuristic: the recorded space of a worktree run that shared its parent
    // space (sharedSpace is set only by parent-space placement) is explicit evidence of where the project's runs
    // actually live — even renamed. A non-worktree run merely opened wherever focus or the coordinator put it, and a
    // pre-feature worktree run owned a per-task space: neither counts. Repo coincidence is weaker: many ordinary
    // spaces have a folder or a terminal inside the project repo without being its parent.
    const recorded = [...runs].filter((r) => r?.project === project.id && r.space && r.worktree && r.sharedSpace)
      .sort((a, b) => (b.started ?? 0) - (a.started ?? 0)).map((r) => r.space)
      .find((id) => mine.some((sp) => sp.id === id));
    if (recorded) return recorded;
    const roots = [...new Set([repo, ...(project.repos ?? []).map((r) => r?.path)].map(slashless).filter(Boolean))];
    if (roots.length) {
      for (const sp of mine) if (roots.some((root) => within(sp?.folder, root))) return sp.id ?? null;
      for (const sp of mine) {
        const tabs = new Set((sp?.tabs ?? []).map((t) => t.id));
        if (panes.some((p) => tabs.has(p.tab) && roots.some((root) => within(p.cwd, root)))) return sp.id ?? null;
      }
    }
  }
  const fp = focused?.space ?? null;
  if (fp && !focused?.machine) {
    const sp = spaces.find((x) => x?.id === fp);
    if (!sp || !sp.machine) return fp;
  }
  return null;
}
