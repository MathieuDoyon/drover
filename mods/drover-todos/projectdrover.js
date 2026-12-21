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
