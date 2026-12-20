// Left nav model (S1, #145). Pure: no host import, no state. The nav mod reads spaces()/panes() and isEnabled() and passes them in;
// actionFor() returns the commands to run, never runs them. openScreen/openPreset moved here from drover-tabs/main.js.

// kind "screen": one mod in a tab. "preset": a tab named `name` with `mods[0]` and `mods[1]` split to the right. "config": the Config dialog. `mods` are the screens the item needs (all must be enabled) and the screens that make it active.
// kind "page": a stack child with no tab behind it (Agents: the terminal view; Artifacts): it exists only with Full pages on, needs no mod, and is neither listed nor run with Full pages off.
export const ITEMS = [
  { id: "agents", label: "Agents", zone: "top", kind: "page", mods: [] },
  { id: "work", label: "Work", zone: "top", kind: "screen", name: "Work", mods: ["drover-board"] }, // Board alone: Tasks stays in the right sidebar
  { id: "runs", label: "Runs", zone: "top", kind: "screen", name: "Runs", mods: ["drover-runs"] },
  { id: "sources", label: "Sources", zone: "top", kind: "preset", name: "Sources", mods: ["drover-jira", "drover-github"] },
  { id: "projects", label: "Projects", zone: "top", kind: "screen", name: "Projects", mods: ["drover-projects"] },
  { id: "wakeups", label: "Wakeups", zone: "top", kind: "screen", name: "Wakeups", mods: ["drover-wakeups"] },
  { id: "artifacts", label: "Artifacts", zone: "top", kind: "page", mods: [] },
  { id: "squads", label: "Squads", zone: "bottom", kind: "screen", name: "Squads", mods: ["drover-agents"] },
  { id: "settings", label: "Settings", zone: "bottom", kind: "config", mods: ["drover-config"] },
];

// Full pages (FP1): the center of the layout is a stack (PAGE_STACK) with one child per page. A nav click selects a child instead of opening a tab.
// Child ids carry a prefix because `work` (the work column) and `agents` (the sidebar list) are layout node ids already. A new page is one more ITEM plus one more child in layouts/drover.json.
export const PAGE_STACK = "pages";
const childOf = (id) => `page-${id}`;
export const PAGES = ITEMS.filter((i) => i.kind !== "config").map((i) => childOf(i.id));
const select = (id) => [["layout.select", { stack: PAGE_STACK, child: childOf(id) }]];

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
// With `full` on (the stack's active child is `page`): a screen or preset selects its child, the shown one returns to the agents child, and no tab or pane command is ever returned.
// "agents" is the way back: nothing to run when the agents child is already shown (the compare guard). A "page" item does nothing with `full` off.
export function actionFor(id, { spaces, panes, enabled, full = false, page } = {}) {
  if (full && id === "agents") return { commands: page === childOf("agents") ? [] : select("agents") };
  const item = itemOf(id);
  if (!item || disabled(item, enabled) || (item.kind === "page" && !full)) return null;
  if (full && item.kind !== "config") return { commands: select(page === childOf(item.id) ? "agents" : item.id) };
  const st = { spaces, panes };
  if (item.kind === "preset") return { commands: openPreset(item.name, item.mods[0], item.mods[1], st) };
  if (item.kind === "screen") return { commands: openScreen(item.name, item.mods[0], st) };
  return { commands: [], overlay: CONFIG_DIALOG };
}

// The item of the active tab of the active space. The focused pane of that tab decides (a tab can mix screens); with no focused pane there
// (focus is in another tab) or a focused pane that is no item, the first item that shows one of its screens wins. An unknown tab, or no tab, gives null.
export function activeItem({ spaces, panes, full = false, page } = {}) {
  if (full) return ITEMS.find((i) => i.kind !== "config" && page === childOf(i.id))?.id ?? null; // the shown stack child decides, never the active tab: page-agents is Agents
  const tab = activeSpace(spaces)?.tabs?.find((x) => x.active);
  if (!tab) return null;
  const here = (panes ?? []).filter((p) => p.tab === tab.id);
  const of = (mod) => ITEMS.find((i) => i.mods.includes(mod))?.id;
  const focused = here.find((p) => p.focused);
  return (focused && of(focused.mod)) || ITEMS.find((i) => i.mods.some((m) => here.some((p) => p.mod === m)))?.id || null;
}

// What the nav renders: every item with its zone, label, disabled and active state. The page items (Agents, Artifacts) only with Full pages on.
export function items(st, enabled) {
  const active = activeItem(st);
  return ITEMS.filter((i) => i.kind !== "page" || st?.full).map((i) => ({ id: i.id, label: i.label, zone: i.zone, disabled: disabled(i, enabled), active: i.id === active }));
}

// What to do with the left sidebar (hide it on a page, show it again) as "hide" | "show" | null. Pure; the nav looks every 500 ms and passes:
// page: the shown page's item id (null or "agents": none), last: the page at the previous look (undefined: the first look of this session), hide: the "Hide agent list on pages" setting,
// hidden: the sidebar is hidden now, ours: this look hid it.
// Hiding happens on entering a page only, so a sidebar the person restored on a page stays shown. Showing happens on leaving a page and at the first look of a session,
// so a crash or a restart never strands it hidden. A sidebar hidden by hand with no page is left alone.
export function sidebarPlan({ page, last, hide, hidden, ours }) {
  const onPage = Boolean(page) && page !== "agents";
  const wasOn = Boolean(last) && last !== "agents";
  if (onPage) {
    if (hide && !hidden && !wasOn) return "hide";
    return !hide && hidden && ours ? "show" : null;
  }
  return hidden && (last === undefined || wasOn) ? "show" : null;
}

// The focus key: "space/tab", plus "/pane" when a terminal pane of that tab has the focus; null with no active tab. A change of it between two looks is an intentional switch of tab, space or agent
// (shortcut, restored sidebar, agent list). A mod pane (terminal null) never counts, so focus moving into a page's own block is not a choice of agent; the page's own selects never change it.
export function focusKey(spaces, panes) {
  const space = activeSpace(spaces);
  const tab = space?.tabs?.find((x) => x.active);
  if (!tab) return null;
  const pane = (panes ?? []).find((p) => p.tab === tab.id && p.focused && p.terminal);
  return `${space.id ?? ""}/${tab.id}${pane ? `/${pane.pane}` : ""}`;
}

const parts = (key) => String(key).split("/");

// The baseline to keep for the next look: the new key, but the pane stays known while no terminal has the focus (the tab is the same), so a pass through a mod block is not forgotten.
export function nextFocus(last, now) {
  if (typeof now !== "string") return last;
  const [ls, lt, lp] = typeof last === "string" ? parts(last) : [];
  const [ns, nt, np] = parts(now);
  return !np && lp && ls === ns && lt === nt ? last : now;
}

// A page is shown and the focus key changed since the previous look: leave the page (select the agents child). The first look of a session (last undefined) and a missing key never leave.
// The pane part counts only when both keys know it.
export function leavesPage({ page, last, now }) {
  if (!page || page === "agents" || typeof last !== "string" || typeof now !== "string") return false;
  const [ls, lt, lp] = parts(last), [ns, nt, np] = parts(now);
  return ls !== ns || lt !== nt || Boolean(lp && np && lp !== np);
}
