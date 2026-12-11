// Drover Tabs: capsule tabs with agent status and the Tasks column toggle. The screens and presets live in drover-nav (S1, #145). The Needs count lives in the switch tab and the Dock badge.
// Made for the "drover" layout (a copy of main with a right "drover" column). Based on the shipped tabs mod.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, layout, settings, shared, setBadge } from "herdr";
import { bind, isEnabled, load as loadCfg, cfg, ready as cfgReady } from "./config.js";
import { createDockBadge } from "./dockbadge.js";
import { modSettings, startNeeds } from "./io.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class DroverTabs extends View {
  init(_props, cx) {
    bind({ shared, modSettings }); // the Tasks switch lives in shared "drover.config"; read live on each render
    // Tasks' and this mod's own mod.json settings are the layer under that override: load them, then repaint (each in its own task).
    for (const mod of ["drover-tasks", "drover-tabs"]) cx.spawn(async (cx) => { await loadCfg(mod); cx.notify(); });
    this.needs = startNeeds(cx); // the Dock badge count: own cache and 1 s timer, read-only in render
    // The Dock badge (T-MWO6FADBCH4): THIS bar is the only writer of setBadge (no other mod writes it).
    // The write runs from this 1 s timer and from close(), never from render; it reads the cache's memory and the setting (it waits for the mod.json layer).
    this.badge = createDockBadge({
      count: () => this.needs.get().counts.needs,
      enabled: () => cfg("drover-tabs", "dock_badge") !== false,
      setBadge: (text) => setBadge(text),
    });
    const sync = () => { if (cfgReady("drover-tabs")) this.badge.sync(); }; // nothing is written before the mod.json layer is known
    cx.timer.every(1000, sync);
    sync();
    this.pressed = null; // index of the tab pressed; release on another tab moves it there
    this.scroll = ScrollHandle.new();
  }

  // The host closes the bar at quit: clear the badge.
  async close(_cx) { this.badge?.clear(); }

  render() {
    const t = theme();
    const space = spaces().find((p) => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex((tab) => tab.active);
    if (shown[active]?.id !== this.selected) {
      this.selected = shown[active]?.id;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const capsule = (id, on) => h_flex().id(id).h(28).px(12).gap(7).flex_none().items_center().rounded(14).text_size(12.5)
      .border(1).border_color(on ? t.accent : t.border).bg(on ? t.raised : t.background).text_color(on ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop);

    const item = (c, i) => {
      const program = panes().find((p) => p.tab === c.id && p.program?.agent)?.program ?? panes().find((p) => p.tab === c.id)?.program;
      const name = /^tb\d+$/.test(c.name) ? program?.name ?? "Terminal" : c.name;
      return capsule(`tab-${c.id}`, c.active)
        .when(this.pressed !== null && this.pressed !== i, (el) => el.hover((s) => s.border_color(t.accent)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); cx.notify(); })
        .on_mouse_up("left", (_e, cx) => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: i + 1 });
          else run("tab.select", { id: c.id });
          cx.notify();
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), (el) => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", (el) => el.child(div().size(7).rounded(4).bg(t[c.status])))
        .when(c.active, (el) => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };

    const root = layout(), nav = find(root, "nav"), sidebar = find(root, "sidebar"), column = find(root, "drover"), w = window();
    // The traffic lights sit over the nav (64 px, first in the layout) and then the sidebar: the bar only needs the part of them that reaches past both.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (nav?.hidden ? 0 : nav?.size?.px ?? 0) - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    // Tasks off: this capsule does nothing and the column stays as it is (empty). The owner's cmd-alt-b is bound in keys.json
    // straight to layout.toggle, which a mod cannot gate: it still toggles the empty column. Do not edit keys.json from here.
    const tasksOn = column && !column.hidden && isEnabled("drover-tasks");

    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(6).items_center().bg(t.canvas ?? t.chrome)
      .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
      .on_scroll_wheel((e) => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(6).overflow_x_scrollbar().track_scroll(this.scroll)
        .children(shown.map(item))
        .child(capsule("tab-new", false).px(10).on_click(() => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })).child("+")))
      .when(Boolean(column), (el) => el.child(capsule("tasks", tasksOn).on_click(() => { if (isEnabled("drover-tasks")) run("layout.toggle", { id: "drover" }); }).child("Tasks")))
      .when(w?.buttons, (el) => el.child(capsule("close-window", false).px(10).on_click(() => run("window.close")).child(svg("mods/pane/close.svg").size(12))));
  }
}
