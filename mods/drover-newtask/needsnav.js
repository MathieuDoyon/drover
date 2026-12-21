// Needs-you navigation (T-MWO2HFFHWRB, Rev 3). The `drover` column holds three pages as blocks: Room, Tasks and Needs you.
// Shown/hidden is Herdr's own persisted click state, so the page survives a restart. Pure: showPage() returns commands, runPage() runs them.
export const COLUMN = "drover", ROOM = "drover-room", TASKS = "drover-tasks", NEEDS = "drover-needs";

// Room page: Room + Tasks. Needs page: the column too (the chip can be clicked while it is hidden), then only Needs you.
export function showPage(page) {
  if (page === "needs") return [["layout.show", { id: COLUMN }], ["layout.hide", { id: ROOM }], ["layout.hide", { id: TASKS }], ["layout.show", { id: NEEDS }]];
  return [["layout.show", { id: ROOM }], ["layout.show", { id: TASKS }], ["layout.hide", { id: NEEDS }]];
}
export const runPage = (run, page) => { for (const [cmd, args] of showPage(page)) run(cmd, args); };

// The upgrade heal (T-MXWC4G0Q985): the default layout dropped the Needs-you page, but clicks persisted from the old Needs page
// hide Room and Tasks under their unchanged ids — an empty right dock no click can leave. When the layout has no Needs block and BOTH
// children are hidden, show them again. One visible child (a deliberate or half-applied state) is not the Needs-page signature and is left
// alone; so is a compatibility layout that still carries the Needs block (both hidden = the Needs page is showing). Never the column itself:
// the owner's cmd-alt-b hide is respected. Idempotent: it only commands what the state is not, so a timer can repeat it without a loop.
export function healNeedsClicks(root) {
  if (findNode(root, NEEDS)) return [];
  const room = findNode(root, ROOM), tasks = findNode(root, TASKS);
  if (!room?.hidden || !tasks?.hidden) return [];
  return [["layout.show", { id: ROOM }], ["layout.show", { id: TASKS }]];
}

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = findNode(c, id); if (f) return f; }
  return null;
}
// Read from the shown layout, never stored: needs shown AND room hidden is the needs page. Anything else (default, half applied, other layout) is room,
// so the next click on a page heals a half-applied state.
export function pageOf(root) {
  const needs = findNode(root, NEEDS), room = findNode(root, ROOM);
  return needs && room && !needs.hidden && room.hidden ? "needs" : "room";
}
