// Drover Nav: the 64 px left rail of the "drover" layout (S1, #145). Replaces the "Drover ▾" menu of drover-tabs.
// No state of its own: items() reads spaces()/panes() in render (memory only); a click runs what _lib/nav.js returns.
// A focus change or a clock tick only repaints. Nothing here starts an agent or answers an ask. The Needs count is not here: the right column has its page and switch.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, shared } from "herdr";
import { bind, isEnabled, load as loadCfg } from "./config.js";
import { modSettings } from "./io.js";
import { ITEMS, actionFor, items } from "./nav.js";

const MODS = [...new Set(ITEMS.flatMap((i) => i.mods))];
// Text glyphs, not svg files: nothing to ship or to resolve. ponytail: swap for svg icons when the owner picks a set.
const ICON = { work: "▦", runs: "▶", sources: "⇄", projects: "▣", wakeups: "◷", squads: "🏭", settings: "⚙" };
const hhmm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export default class DroverNav extends View {
  init(_props, cx) {
    bind({ shared, modSettings }); // the screens' on/off switches live in shared "drover.config"; read live on each render
    // Each item's mod.json `enabled` is the layer under the shared override: load them all, each in its own task, repainting as each settles.
    for (const mod of MODS) cx.spawn(async (cx) => { await loadCfg(mod); cx.notify(); });
    cx.timer.every(30000, () => cx.notify()); // the clock: a repaint, never a navigation
  }

  render() {
    const t = theme();
    const state = { spaces: spaces(), panes: panes() };
    const list = items(state, isEnabled);
    const go = (id) => (_e, cx) => {
      cx.stop_propagation();
      const act = actionFor(id, { ...state, spaces: spaces(), panes: panes(), enabled: isEnabled }); // fresh at click time; null when disabled
      if (!act) return;
      for (const [cmd, args] of act.commands) run(cmd, args);
      if (act.overlay) openOverlay(act.overlay);
    };
    // The nav block is a window drag area (the strip under the traffic lights): a press on an item must not start a drag.
    // Enabled entries are keyboard tab stops (in order) and Enter or Space runs the same path as a click. A plain element has no keyboard activation of its own,
    // so on_click never fires twice. Disabled entries are not focusable.
    let stop = 0;
    const entry = (i) => v_flex().id(`nav-${i.id}`).w_full().h(52).items_center().justify_center().gap(2).rounded(8)
      .text_color(i.disabled ? t.dim : i.active ? t.foreground : t.muted)
      .when(i.active, (el) => el.bg(t.raised))
      .when(!i.disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(go(i.id))
        .tab_index(stop++).on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") go(i.id)(e, cx); }))
      .child(div().text_size(16).child(ICON[i.id]))
      .child(div().max_w(60).truncate().text_size(10.5).child(ITEMS.find((x) => x.id === i.id).label));
    const zone = (z) => list.filter((i) => i.zone === z).map(entry);
    return v_flex().id("nav-root").size_full().w(64).px(6).pb(6).pt(46).gap(2).bg(t.chrome)
      .child(v_flex().flex_1().min_h(0).gap(2).children(zone("top")))
      .child(v_flex().gap(2).items_center().children(zone("bottom")).child(div().id("nav-clock").py(6).text_size(11).text_color(t.dim).child(hhmm())));
  }
}
