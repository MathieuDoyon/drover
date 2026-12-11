// Left nav model (S1, #145). Pure: no host import, no state. The nav mod reads spaces()/panes() and isEnabled() and passes them in;
// actionFor() returns the commands to run, never runs them. openScreen/openPreset moved here from drover-tabs/main.js.

// kind "screen": one mod in a tab. "preset": a tab named `name` with `mods[0]` and `mods[1]` split to the right. "config": the Config dialog. `mods` are the screens the item needs (all must be enabled) and the screens that make it active.
export const ITEMS = [
  { id: "work", label: "Work", zone: "top", kind: "screen", name: "Work", mods: ["drover-board"] }, // Board alone: Tasks stays in the right sidebar
  { id: "runs", label: "Runs", zone: "top", kind: "screen", name: "Runs", mods: ["drover-runs"] },
  { id: "sources", label: "Sources", zone: "top", kind: "preset", name: "Sources", mods: ["drover-jira", "drover-github"] },
  { id: "projects", label: "Projects", zone: "top", kind: "screen", name: "Projects", mods: ["drover-projects"] },
  { id: "wakeups", label: "Wakeups", zone: "top", kind: "screen", name: "Wakeups", mods: ["drover-wakeups"] },
  { id: "squads", label: "Squads", zone: "bottom", kind: "screen", name: "Squads", mods: ["drover-agents"] },
  { id: "settings", label: "Settings", zone: "bottom", kind: "config", mods: ["drover-config"] },
];

const CONFIG_DIALOG = { mod: "drover-config", kind: "dialog", width: 860, height: 620 };
const activeSpace = (spaces) => (Array.isArray(spaces) ? spaces : []).find((p) => p.active);

// A screen already open as a tab in this space is selected, else a new tab opens. A tab that holds other panes too (a legacy Squads + Runs split)
// also gets the focus moved to the screen's pane (pane.focus {pane}); no pane is closed, split or moved.
function openScreen(name, mod, { spaces, panes }) {
  const all = panes ?? [];
  const tab = activeSpace(spaces)?.tabs?.find((x) => all.some((p) => p.tab === x.id && p.mod === mod));
  if (!tab) return [["tab.new", { name, mod }]];
  const here = all.filter((p) => p.tab === tab.id);
  const target = here.find((p) => p.mod === mod);
  return here.length > 1 && target?.pane ? [["tab.select", { id: tab.id }], ["pane.focus", { pane: target.pane }]] : [["tab.select", { id: tab.id }]];
}

// A tab with that name that already shows BOTH screens is selected. Else a new tab opens (its pane has the focus) and the right screen splits in:
// a tab with only one child is not reused, the full preset opens.
function openPreset(name, left, right, { spaces, panes }) {
  const has = (x, mod) => (panes ?? []).some((p) => p.tab === x.id && p.mod === mod);
  const tab = activeSpace(spaces)?.tabs?.find((x) => x.name === name && has(x, left) && has(x, right));
  if (tab) return [["tab.select", { id: tab.id }]];
  return [["tab.new", { name, mod: left }], ["pane.split", { direction: "right", mod: right }]];
}

const itemOf = (id) => ITEMS.find((i) => i.id === id);
const disabled = (item, enabled) => !item.mods.every((m) => enabled(m));

// { commands, overlay? } for an item, or null: unknown id, or a disabled mod (a disabled item does nothing).
// A preset needs both screens on, so a missing companion disables it.
export function actionFor(id, { spaces, panes, enabled }) {
  const item = itemOf(id);
  if (!item || disabled(item, enabled)) return null;
  const st = { spaces, panes };
  if (item.kind === "preset") return { commands: openPreset(item.name, item.mods[0], item.mods[1], st) };
  if (item.kind === "screen") return { commands: openScreen(item.name, item.mods[0], st) };
  return { commands: [], overlay: CONFIG_DIALOG };
}

// The item of the active tab of the active space. The focused pane of that tab decides (a tab can mix screens); with no focused pane there
// (focus is in another tab) or a focused pane that is no item, the first item that shows one of its screens wins. An unknown tab, or no tab, gives null.
export function activeItem({ spaces, panes } = {}) {
  const tab = activeSpace(spaces)?.tabs?.find((x) => x.active);
  if (!tab) return null;
  const here = (panes ?? []).filter((p) => p.tab === tab.id);
  const of = (mod) => ITEMS.find((i) => i.mods.includes(mod))?.id;
  const focused = here.find((p) => p.focused);
  return (focused && of(focused.mod)) || ITEMS.find((i) => i.mods.some((m) => here.some((p) => p.mod === m)))?.id || null;
}

// What the nav renders: every item with its zone, label, disabled and active state.
export function items(st, enabled) {
  const active = activeItem(st);
  return ITEMS.map((i) => ({ id: i.id, label: i.label, zone: i.zone, disabled: disabled(i, enabled), active: i.id === active }));
}
