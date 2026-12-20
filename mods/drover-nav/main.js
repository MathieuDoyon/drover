// Drover Nav: the 76 px left rail of the "drover" layout (S1, #145). Replaces the "Drover ▾" menu of drover-tabs.
// No state of its own: items() reads spaces()/panes() in render (memory only); a click runs what _lib/nav.js returns.
// A focus change or a clock tick only repaints. Nothing here starts an agent or answers an ask. The Needs count is not here: the right column has its page and switch.
import { View, div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, shared, setShared, layout, setBadge } from "herdr";
import { bind, isEnabled, load as loadCfg, cfg, ready } from "./config.js";
import { modSettings, startNeeds } from "./io.js";
import { createDockBadge } from "./dockbadge.js";
import { ITEMS, PAGE_STACK, actionFor, focusKey, items, leavesPage, nextFocus, sidebarPlan } from "./nav.js";
import { sidebarSettle, HID_KEY } from "./agentside.js";

const MODS = [...new Set([...ITEMS.flatMap((i) => i.mods), "drover-nav", "drover-tabs"])];
// Lucide outline icons (stroke 1.75, 24 box) in mods/drover-nav/icons/<item id>.svg, drawn at 22 px. The path is from the app root, like drover-tasks. "list" is the restore control.
const icon = (id) => svg(`mods/drover-nav/icons/${id}.svg`).size(22);
const findNode = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => findNode(c, id)).find(Boolean) ?? null);
const AGENTS = "page-agents";
const HEADER = "tabs-header", CAPSULES = "tabs", T3 = "t3-tabs";
// The page settings are decided once the nav's own mod.json layer has loaded, or when the person's shared override sets both: until then a look does nothing and a click does nothing,
// so the schema defaults (true / true) never act in place of an inherited OFF.
const decided = () => ready("drover-nav") || ["full_pages", "hide_agent_list"].every((k) => typeof shared("drover.config")?.["drover-nav"]?.[k] === "boolean"); // a malformed saved value falls back to the default in cfg(), so it does not count
const hhmm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export default class DroverNav extends View {
  init(_props, cx) {
    this.focus = undefined; // the focus key (active space/tab) at the previous look
    this.last = undefined; // the page seen at the previous look; undefined until the first look finds the layout
    this.ours = false; // the last look hid the sidebar
    bind({ shared, modSettings }); // the screens' on/off switches live in shared "drover.config"; read live on each render
    // Each item's mod.json `enabled` is the layer under the shared override: load them all, each in its own task, repainting as each settles.
    for (const mod of MODS) cx.spawn(async (cx) => { await loadCfg(mod); cx.notify(); });
    if (findNode(layout(), HEADER)) {
      const needs = startNeeds(cx);
      this.badge = createDockBadge({
        count: () => needs.get().counts.needs,
        enabled: () => cfg("drover-tabs", "dock_badge") !== false,
        setBadge,
      });
      const sync = () => { if (ready("drover-tabs")) this.badge.sync(); };
      cx.timer.every(1000, sync);
      sync();
    }
    cx.timer.every(30000, () => cx.notify()); // the clock: a repaint, never a navigation
    cx.timer.every(500, () => this.look()); // the pages: leave a page whose setting went off, hide and show the left sidebar (see look())
  }

  close() { this.badge?.clear(); }

  // The page shell's one owner (FP1). It reads the layout and runs layout.select / layout.hide / layout.show only when the state differs from what is wanted, so it cannot loop.
  // A layout without the `pages` stack or the `sidebar` column (another layout) is left alone.
  look() {
    const root = layout();
    const header = findNode(root, HEADER), override = shared("drover.config")?.["drover-nav"]?.t3_tabs;
    if (header && (ready("drover-nav") || typeof override === "boolean")) {
      const child = cfg("drover-nav", "t3_tabs") ? T3 : CAPSULES;
      if (header.active !== child) run("layout.select", { stack: HEADER, child });
    }
    const sideOverride = shared("drover.config")?.["drover-nav"]?.agent_sidebar;
    if (findNode(root, "agent-sidebar") && (ready("drover-nav") || typeof sideOverride === "boolean")) {
      const prev = shared(HID_KEY) ?? [];
      const { commands, hid } = sidebarSettle({ on: Boolean(cfg("drover-nav", "agent_sidebar")), root, hid: prev });
      if (JSON.stringify(hid) !== JSON.stringify(prev)) setShared(HID_KEY, hid);
      for (const [name, args] of commands) run(name, args);
    }
    if (!decided()) return;
    const stack = findNode(root, PAGE_STACK), side = findNode(root, "sidebar");
    if (!stack || !side) return;
    const full = cfg("drover-nav", "full_pages");
    if (!full && stack.active && stack.active !== AGENTS) run("layout.select", { stack: PAGE_STACK, child: AGENTS }); // Full pages went off on a page: back to the agents
    let page = full && stack.active ? stack.active.replace(/^page-/, "") : null;
    // An intentional switch of the active tab or space (shortcut, the restored sidebar, the agent list) leaves the page: the agents child is selected once (the page is gone at the next look).
    const key = focusKey(spaces(), panes());
    if (leavesPage({ page, last: this.focus, now: key })) { run("layout.select", { stack: PAGE_STACK, child: AGENTS }); page = null; }
    this.focus = nextFocus(this.focus, key); // a missing key (no tab for a moment) keeps the last known one
    const hidden = Boolean(side.hidden);
    const act = sidebarPlan({ page, last: this.last, hide: cfg("drover-nav", "hide_agent_list"), hidden, ours: this.ours });
    if (act) run(act === "hide" ? "layout.hide" : "layout.show", { id: "sidebar" });
    this.ours = act === "hide" || (this.ours && hidden && act !== "show");
    this.last = page;
  }

  render() {
    const t = theme();
    const root = layout();
    const stack = findNode(root, PAGE_STACK);
    const full = Boolean(stack) && cfg("drover-nav", "full_pages");
    const state = { spaces: spaces(), panes: panes(), full, page: stack?.active };
    const list = items(state, isEnabled);
    const go = (id) => (_e, cx) => {
      cx.stop_propagation();
      if (!decided()) return; // the settings are still loading
      const now = findNode(layout(), PAGE_STACK);
      const act = actionFor(id, { ...state, spaces: spaces(), panes: panes(), enabled: isEnabled, page: now?.active }); // fresh at click time; null when disabled
      if (!act) return;
      for (const [cmd, args] of act.commands) run(cmd, args);
      this.focus = nextFocus(this.focus, focusKey(spaces(), panes())); // an explicit navigation is newer than any earlier tab change: refresh the baseline so the look cannot cancel it
      this.look(); // the sidebar follows at once; the timer repeats the same look and finds nothing to do
      if (act.overlay) openOverlay(act.overlay);
    };
    // The nav block is a window drag area (the strip under the traffic lights): a press on an item must not start a drag.
    // Enabled entries are keyboard tab stops (in order) and Enter or Space runs the same path as a click. A plain element has no keyboard activation of its own,
    // so on_click never fires twice. Disabled entries are not focusable.
    let stop = 0;
    // The NavRail artboard: a raised pill (62 x 56 px, radius 12) with the 22 px icon over an 11 px / 500 label, 3 px apart.
    const pill = (id, glyph, label, active, color) => v_flex().id(id).w(62).h(56).items_center().justify_center().gap(3).rounded(12).text_color(color)
      .when(active, (el) => el.bg(t.raised))
      .child(glyph).child(div().max_w(60).truncate().text_size(11).line_height("14px").font_medium().child(label));
    const entry = (i) => pill(`nav-${i.id}`, icon(i.id), i.label, i.active, i.disabled ? t.dim : i.active ? t.foreground : t.muted)
      .when(!i.disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(go(i.id))
        .tab_index(stop++).on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") go(i.id)(e, cx); }));
    // Agents (page items only with Full pages on) leads the top zone and a separator closes it off from the pages.
    const zone = (z) => list.filter((i) => i.zone === z).flatMap((i) => (i.id === "agents" ? [entry(i), div().id("nav-sep").w(36).h(1).my(6).bg(t.border)] : [entry(i)]));
    const plain = (id, glyph, label, on_click) => pill(id, glyph, label, false, t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(on_click)
      .tab_index(stop++).on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") on_click(e, cx); });
    const restore = Boolean(stack) && stack.active !== "page-artifacts" && Boolean(findNode(root, "sidebar")?.hidden);
    const lead = () => restore ? [plain("nav-restore", icon("list"), "List", (_e, cx) => { cx.stop_propagation(); run("layout.show", { id: "sidebar" }); this.look(); })] : [];
    return v_flex().id("nav-root").size_full().w(76).pb(10).pt(46).gap(4).bg(t.chrome)
      .child(v_flex().flex_1().min_h(0).gap(4).items_center().children([...zone("top"), ...lead()]))
      .child(v_flex().gap(4).items_center().children(zone("bottom")).child(div().id("nav-clock").py(6).text_size(11).text_color(t.dim).child(hhmm())));
  }
}
