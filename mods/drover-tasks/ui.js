// Small view pieces shared by the Room and the task editor.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Switch, Toggle } from "gpui-base";
import { openOverlay, theme, run, layout } from "herdr";
import { gate } from "./config.js";

// The New wakeup dialog of drover-wakeups, aimed at `target` (a task id or terminal): its terminal fields are hidden.
export const openNewWakeup = (target) => openOverlay({ mod: "drover-wakeups", kind: "dialog", modal: true, width: 540, props: { wakeEdit: null, wakeTarget: target } });

// A section heading: title, optional count badge, optional element on the right.
export const section = (t, title, count, extra) => h_flex().pt(18).pb(6).gap(6).items_center()
  .child(div().text_size(13).font_medium().child(title))
  .when(count != null, (el) => el.child(div().px(5).rounded(4).bg(t.raised).text_size(11).text_color(t.muted).child(String(count))))
  .child(div().flex_1()).when(Boolean(extra), (el) => el.child(extra));

export const toggle = (t, id, on, action) => div().id(id).w(30).h(17).flex_none().rounded(9).p(2).cursor_pointer()
  .bg(on ? t.foreground : t.input).flex().when(on, (el) => el.justify_end())
  .on_click((_e, cx) => { action(); cx.notify(); })
  .child(div().size(13).rounded(7).bg(on ? t.background : t.muted));

// What a switched-off screen renders (see isEnabled in config.js): one line and a hint, nothing that reads data.
export const DISABLED_TEXT = "Disabled in Drover Config";
export const DISABLED_HINT = "Turn it on in Config (Drover ▾ > Config).";
// What a screen returns when it is not on, else null: the stub when off, an empty neutral view while its settings are still loading.
export const gated = (mod, t = theme()) => { const g = gate(mod); return g === "on" ? null : g === "off" ? disabledStub(t) : div(); };
export const disabledStub = (t = theme()) => v_flex().id("disabled").size_full().p(16).gap(4).items_start().bg(t.surface ?? t.background).text_color(t.foreground)
  .child(div().text_size(13).font_medium().child(DISABLED_TEXT))
  .child(div().text_size(12).text_color(t.dim).child(DISABLED_HINT));

// ---- the page header pieces of the v2 pages (Runs, Wakeups; the artboards' Show chip, switch and Drover sidebar button) ----
const findNode = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => findNode(c, id)).find(Boolean) ?? null);
// The Drover sidebar button: the kit's controlled Toggle (named "Drover sidebar", pressed while the column shows) that toggles the `drover` column,
// the same command as the Tasks capsule and cmd-alt-b. iconPath: the mod's own copy of the icon.
export function sidebarButton(t, iconPath) {
  const column = findNode(layout(), "drover"), on = Boolean(column) && !column.hidden;
  return Toggle.new("drover-sidebar").accessibility_label("Drover sidebar").pressed(on).w(32).h(32).flex_none().flex().items_center().justify_center().rounded(8).bg(t.raised).border_1().border_color(t.input)
    .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.opacity(0.88))
    .on_change(() => run("layout.toggle", { id: "drover" }))
    .child(svg(iconPath).size(16));
}
// The Show chip: one click goes to the next mode.
export const showChip = (t, text, next) => div().id("show-chip").role("button").h(26).px(8).flex_none().flex().items_center().rounded(6).bg(t.raised).border_1().border_color(t.input)
  .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.opacity(0.88)).tab_index(0)
  .on_click((_e, cx) => { next(); cx.notify(); }).on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") { next(); cx.notify(); cx.stop_propagation(); } })
  .child(text);
// The artboard's switch (34 x 20, knob 16): the kit's controlled Switch, so it announces `label` and its checked state; Tab reaches it and Enter or Space toggles it.
// The on-knob is the light foreground (white on blue in the artboard), never the primary button's ink. disabled: drawn dim, announced, no action.
export function pageSwitch(t, id, on, go, { label, disabled = false } = {}) {
  return Switch.new(id).accessibility_label(label ?? id).checked(on).disabled(disabled).w(34).h(20).flex_none().flex().items_center().p(2).rounded_full().bg(on ? t.accent : t.input).opacity(disabled ? 0.5 : 1)
    .when(on, (el) => el.justify_end()).when(!disabled, (el) => el.cursor_pointer())
    .on_change((v, cx) => { go(v, cx); cx.notify(); }) // go gets the event's own Context: the render one is gone by now
    .child(div().w(16).h(16).rounded_full().bg(on ? t.foreground : t.muted));
}
