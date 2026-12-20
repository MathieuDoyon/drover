// Modified for Drover from herdr-t3 (Apache-2.0; see NOTICE).
export const KEY = {
  homeShown: "drover-t3.homeShown",
  pins: "drover-t3.pins",
  notice: "drover-t3.notice",
  focus: "drover-t3.focus",
  spaceIcons: "drover-t3.spaceIcons",
  agentOrder: "drover-t3.agentOrder",
  panels: "drover-t3.panels",
  projects: "drover-t3.projects",
  home: "drover-t3-tabs.home",
  unsettled: "drover-t3-tabs.unsettled",
  compact: "drover-t3-tabs.compact",
  recent: "drover-t3-tabs.recent",
  inboxRows: "drover-t3-inbox.rows",
  inboxScope: "drover-t3-inbox.scope",
  agentsRows: "drover-t3-agents.rows",
  actions: "drover-t3-actions.actions",
  openTarget: "drover-t3.openTarget",
  detailsItems: "drover-t3-actions.detailsItems",
  markdown: "drover-t3-files.markdown",
};

export const closedKey = (mod, popup) => (popup ? `${mod}.${popup}Closed` : `${mod}.closed`);

export function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed == null) return fallback;
    if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
    if (typeof fallback === "object" && fallback !== null) return typeof parsed === "object" && !Array.isArray(parsed) ? parsed : fallback;
    return parsed;
  } catch {
    return fallback;
  }
}
