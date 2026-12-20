// Agent sidebar layout settling (T-MXTFCP5TN5O): the live pure rule behind Settings > Interface > Agent sidebar.
// Canonical copy lives in mods/_lib; install.sh copies it into each drover-* mod. No herdr import: node --test runs this file.
//
//   sidebarSettle({ on, root, hid })   { commands, hid }: the layout commands that make the shown sidebar match the switch (healed each tick). On: the native
//                                      `spaces` and `agents` blocks hide (and are recorded in `hid`) and the `agent-sidebar` block shows. Off: only what is
//                                      recorded comes back; a feature never enabled has no record and changes nothing, and a layout without the block gets none.

export const SIDEBAR = "agent-sidebar", NATIVE = ["spaces", "agents"];

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}

// `hid` is the record of the native blocks THIS feature hid (kept in shared state under HID_KEY by the caller). Returns { commands, hid }: the record to keep.
export const HID_KEY = "drover.agentside.hid";
export function sidebarSettle({ on, root, hid = [] }) {
  const side = find(root, SIDEBAR);
  if (!side) return { commands: [], hid };
  const natives = NATIVE.map((id) => find(root, id)).filter(Boolean);
  const show = (n) => ["layout.show", { id: n.id }], hide = (n) => ["layout.hide", { id: n.id }];
  if (on) {
    const found = natives.filter((n) => !n.hidden); // shown now: hide them, and remember it was this feature that did
    return { commands: [...found.map(hide), ...(side.hidden ? [show(side)] : [])], hid: [...new Set([...hid, ...found.map((n) => n.id)])] };
  }
  const back = natives.filter((n) => n.hidden && hid.includes(n.id)); // only what this feature hid; a list the owner hid stays hidden, and a never enabled feature has no record
  return { commands: [...back.map(show), ...(side.hidden ? [] : [hide(side)])], hid: [] };
}
