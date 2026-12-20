// The Projects screen's Drover button for one project. Pure: the caller passes what it read once (runs, alive terminals, statuses), never a store.
// A Drover counts as live only through droverOf, the same test startGuard uses, so the button and the guard always agree:
// an ended run whose terminal is gone is "none" (Open), never a stale "Go".
import { droverOf, memberStatus } from "./runs.js";
import { repoOf } from "./store.js";
import { remoteOf } from "./remote.js";

const BUSY = new Set(["working", "blocked"]);

// c: { project, runs, alive: Set(address), live: Map(address -> status), launching: boolean }
// -> { state: "missing"|"remote"|"live"|"opening"|"norepo"|"none", dot: "live"|"idle"|"none", label, address, disabled, reason }
export function projectDroverState({ project, runs = [], alive = new Set(), live = new Map(), launching = false } = {}) {
  const base = { dot: "none", address: null, disabled: false, reason: null };
  if (!project) return { ...base, state: "missing", label: "Open Drover", disabled: true, reason: "This project no longer exists." };
  const remote = remoteOf([project], project.id);
  if (remote) return { ...base, state: "remote", label: "Open Drover", disabled: true, reason: `${project.name} lives on ${remote.machine}: open its Drover there.` };
  const address = droverOf(runs, project.id, alive);
  if (address) return { ...base, state: "live", address, dot: BUSY.has(memberStatus(address, live, alive)) ? "live" : "idle", label: "Go to Drover" };
  if (launching) return { ...base, state: "opening", label: "Opening…", disabled: true };
  if (!repoOf({ project: project.id }, [project])) return { ...base, state: "norepo", label: "Open Drover", disabled: true, reason: `${project.name} has no repo path. Press Edit and add one.` };
  return { ...base, state: "none", label: "Open Drover" };
}

// Is any project served by a live Drover? Tasks and Board show "No project Drover" when not.
export const anyProjectDrover = (runs, alive) => runs.some((r) => r.project && droverOf(runs, r.project, alive));
export const NO_DROVER_TEXT = "No project Drover. Open one in Projects.";
