// The one right dock (T-MXTPTXDVE4X, TR1): the Drover sidebar (layout node "drover": room + tasks) and the right column (node "panel": Files / Changes)
// share one place at the right of the window. One at a time, never both. No herdr import: node --test runs this file.
// Canonical copy lives in mods/_lib; install.sh copies it into each drover-* mod.
//
//   dockOf({ drover, panel })                 "drover" | "column" | null | "both" (both is a state to repair, never a goal)
//   dockToggle(want, { drover, panel, view, droverButton, rightColumn })  the layout commands for a click on one of the two buttons
//   dockSettle({ drover, panel, last, droverButton, rightColumn })        the commands that repair the dock: a dock whose Settings switch is off is closed;
//       both open (a key or a saved layout opened the second): the one that was open before `last` is closed, and with none known the panel is.
//   shownIn(root, id)                          a layout node counts as shown when it exists and is not hidden

export const DROVER = "drover";
export const PANEL = "panel";
export const PANEL_STACK = "panel-body";
export const PANEL_VIEWS = ["files", "changes"];
export const PANEL_TABS = [...PANEL_VIEWS]; // the selector's tabs: Files and Changes

const hide = (id) => ["layout.hide", { id }];
const show = (id) => ["layout.show", { id }];

export function shownIn(root, id) {
  const walk = (n) => (n?.id === id ? n : (n?.children ?? []).map(walk).find(Boolean) ?? null);
  const node = walk(root);
  return Boolean(node) && !node.hidden;
}

export function dockOf({ drover, panel }) {
  return drover && panel ? "both" : drover ? "drover" : panel ? "column" : null;
}

export function dockToggle(want, { drover, panel, view, droverButton = true, rightColumn = true }) {
  if (want === "drover") {
    if (!droverButton) return [];
    return drover ? [hide(DROVER)] : [...(panel ? [hide(PANEL)] : []), show(DROVER)];
  }
  if (!rightColumn) return [];
  if (panel) return [hide(PANEL)];
  return [...(drover ? [hide(DROVER)] : []), ["layout.select", { stack: PANEL_STACK, child: PANEL_TABS.includes(view) ? view : PANEL_VIEWS[0] }], show(PANEL)];
}

export function dockSettle({ drover, panel, last = null, droverButton = true, rightColumn = true }) {
  const out = [];
  let d = drover, p = panel;
  if (d && !droverButton) { out.push(hide(DROVER)); d = false; }
  if (p && !rightColumn) { out.push(hide(PANEL)); p = false; }
  if (d && p) out.push(last === "drover" ? hide(DROVER) : hide(PANEL));
  return out;
}
