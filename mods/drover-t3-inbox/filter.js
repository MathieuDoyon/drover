// Modified for Drover from herdr-t3 (Apache-2.0; see NOTICE).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { shared, setShared, run, props, openOverlay, closeOverlay } from "herdr";
import { projectMark } from "./project.js";
import { glow, tip } from "./tip.js";
import { stop, stopsInit, focusRoot } from "./focus.js";
import { step, scrollList } from "./list.js";
import { FIRST } from "./row-model.js";
import { KEY, closedKey } from "./t3-state.js";
import { openMenu } from "./menu.js";
import { button, radiusOf } from "./button.js";
import { hang, opener, popupOpen } from "./trigger.js";
import { namer } from "./name.js";
import { openProjects } from "./io.js";

const MOD = "mods/drover-t3-inbox";
const SCOPE_CLOSED = closedKey("drover-t3-inbox", "scope");
const SCOPE_ROW = 32, SCOPE_SHOWN = 9;
export const SEARCH_KEYS = ["up", "down", "escape"].map((keystroke) => ({
  keystroke, action: `drover_t3_inbox_search_${keystroke}`, context: "InboxSearch > Input",
}));

const fold = (text) => text.normalize("NFC").toLowerCase().trim().replace(/\s+/gu, " ");
const letterOrDigit = /[\p{L}\p{N}]/u;
const cjk = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

function matchQuality(value, query, midWord) {
  const text = fold(value ?? "");
  if (text === query) return 1.5;
  let best = 0;
  for (let i = text.indexOf(query); i !== -1; i = text.indexOf(query, i + 1)) {
    if (i === 0 || cjk.test(text[i]) || !letterOrDigit.test(text[i - 1]) || !letterOrDigit.test(query[0])) {
      const end = i + query.length;
      if (end === text.length || cjk.test(text[end]) || !letterOrDigit.test(text[end])) return 1;
      best = Math.max(best, 0.8);
    } else if (midWord && query.length >= 4) best = Math.max(best, 0.3);
  }
  return best;
}

export function inboxSearchResults(model, query) {
  query = fold(query);
  if (!query) return [];
  const name = namer({ terminals: model.all, spaces: model.sp });
  const branches = new Map(model.ps.map((p) => [p.pane, p.branch]));
  return [...model.pinned, ...model.out, ...model.work, ...model.nap, ...model.put].flatMap((a) => {
    const title = name(a);
    const score = Math.max(matchQuality(title, query, true), 0.6 * matchQuality(branches.get(a.pane), query, false));
    return score ? [{ a, title, score }] : [];
  }).sort((x, y) => y.score - x.score);
}

export function inboxMatches(view, { sp, every }) {
  const q = (view.search?.value?.() ?? "").toLowerCase();
  const home = shared(KEY.home);
  const current = shared(KEY.inboxScope) ?? view.scope ?? [];
  const entrySpaces = new Set(every.map((a) => a.space));
  const eligible = sp.filter((s) => s.id !== home && (entrySpaces.has(s.id) || current.includes(s.id)));
  return [{ id: null, name: "All spaces" }, ...eligible].filter((s) => s.name.toLowerCase().includes(q));
}

export function pickInboxSpace(view, s, shift, cx) {
  if (!s) return;
  const current = shared(KEY.inboxScope) ?? view.scope ?? [];
  const next = !s.id ? [] : !shift ? [s.id] : current.includes(s.id) ? current.filter((id) => id !== s.id) : [...current, s.id];
  view.scope = next;
  setShared(KEY.inboxScope, next);
  try { localStorage.setItem("drover-t3-inbox.scope", JSON.stringify(next)); } catch {}
  view.limit = FIRST;
  if (!shift && props()?.overlay) closeOverlay(props().overlay);
  cx.notify();
}

export function initScopePopup(view, cx) {
  stopsInit(view, cx, "modal");
  view.scope = shared(KEY.inboxScope) ?? [];
  view.scopeAt = 0;
  view.search = InputState.new({ placeholder: "Search spaces…" });
  view.search.on("change", (_e, cx) => { view.scopeAt = 0; cx.notify(); });
  view.search.on("submit", (_e, cx) => view.pick(view.matches(cx)[view.scopeAt], false, cx));
  view.search.focus();
}

export function scopePopupView(view, t, model) {
  const { sp, ps } = model;
  const scope = shared(KEY.inboxScope) ?? view.scope ?? [];
  const avatar = (id, name, size) => projectMark(MOD, sp.find((s) => s.id === id) ?? { name: name ?? "" }, size, t, ps);
  const found = inboxMatches(view, model);
  const choice = (s, i) => {
    const on = s.id ? scope.includes(s.id) : scope.length === 0;
    return h_flex().id(`scope-${s.id ?? "all"}`).h(SCOPE_ROW).px(8).gap(8).flex_none().items_center().rounded(4)
      .when(i === view.scopeAt, (el) => el.bg(t.selected))
      .on_hover((over, cx) => { if (over && view.scopeAt !== i) { view.scopeAt = i; cx.notify(); } })
      .role("button").accessibility_label(s.name)
      .on_click((e, cx) => view.pick(s, Boolean(e?.modifiers?.shift), cx))
      .when(Boolean(s.id), (el) => el.on_mouse_down("right", (_e, cx) => {
        if (props()?.overlay) closeOverlay(props().overlay);
        openMenu(view, "space", { id: s.id }, cx, props()?.menu ?? "drover-t3-menu");
      }))
      .child(div().relative().flex_none()
        .child(s.id ? avatar(s.id, s.name, 16) : svg(`${MOD}/icons/folder.svg`).size(16).text_color(t.muted))
        .when(on, (el) => el.child(h_flex().absolute().right(-6).bottom(-6).size(16).rounded_full().bg(t.accent)
          .border(2).border_color(t.popover).items_center().justify_center()
          .child(svg(`${MOD}/icons/check.svg`).size(8).text_color("#ffffff")))))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(s.name));
  };
  return focusRoot(view, v_flex().id("inbox-scope-panel").size_full().p(4).rounded(8)
    .bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(14)
    .on_key_down((e, cx) => {
      if (e.key === "escape" && props()?.overlay) { closeOverlay(props().overlay); cx.stop_propagation(); return; }
      const to = step(e, view.scopeAt, view.matches(cx).length);
      if (to < 0) return;
      view.scopeAt = to;
      cx.stop_propagation();
      cx.notify();
    })
    .child(h_flex().mx(8).mt(5).h(33).pb(6).gap(4).flex_none().items_center().border_b_1().border_color(t.border)
      .child(svg(`${MOD}/icons/search.svg`).size(16).flex_none().text_color(t.dim))
      .child(Input.new(view.search).flex_1().h_full().text_size(14).text_color(t.foreground)))
    .child(div().pt(5).flex_none()
      .when(found.length > 0, (el) => el.child(scrollList(view, "inbox-scope-list", {
        count: found.length, row: SCOPE_ROW, at: view.scopeAt, height: Math.min(found.length, SCOPE_SHOWN) * SCOPE_ROW,
        draw: (i) => choice(found[i], i), wheeled: (keep) => { view.scopeAt = keep; },
      })))
      .when(found.length === 0, (el) => el.child(div().p(8).text_center().line_height("20px").text_color(t.dim).child("No matching spaces.")))));
}

export function inboxTop(view, t, model) {
  const { sp, ps, scope } = model;
  const avatar = (id, name, size) => projectMark(MOD, sp.find((s) => s.id === id) ?? { name: name ?? "" }, size, t, ps);
  const scoped = sp.filter((s) => scope.includes(s.id));
  const scopeOpen = popupOpen(view, "inbox-scope", SCOPE_CLOSED);
  const openScope = (bounds) => openOverlay({
    mod: "drover-t3-inbox", kind: "popup", width: 288, height: 340,
    ...hang(bounds, 288, { align: "start" }),
    props: { scopePopup: true, menu: props()?.menu ?? "drover-t3-menu" },
  });
  const filterBtn = opener(view, { id: "inbox-scope", closed: SCOPE_CLOSED, onOpen: openScope })(
    button(t, "inbox-scope", {
      size: "sm", hot: view.hot === "inbox-scope", on: scopeOpen,
      label: scoped.length ? `Filter by space: ${scoped.map((s) => s.name).join(", ")}` : "Filter by space",
      icon: scoped.length ? undefined : `${MOD}/icons/list-filter.svg`,
    }).on_hover(glow(view, "inbox-scope"))
      .when(scoped.length > 0, (el) => el.child(scoped.length > 1
        ? h_flex().children(scoped.slice(0, 2).map((s, i) => i === 0 ? avatar(s.id, s.name, 14)
          : h_flex().flex_none().ml(-6).rounded(6).border(2).border_color(t.chrome).child(avatar(s.id, s.name, 14))))
        : avatar(scoped[0].id, scoped[0].name, 16))));

  const search = stop(view, t, "inbox-search", h_flex().id("inbox-search").flex_1().min_w(0).h(32).px(8).gap(8)
    .items_center().rounded(6).text_size(14).font_medium().text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .role("button").accessibility_label("Search")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); run("mod.open", { name: "drover-jump" }); })
    .child(svg(`${MOD}/icons/search.svg`).size(16).flex_none().text_color(t.dim))
    .child(div().flex_1().min_w(0).truncate().child("Search")),
    6, { enter: () => run("mod.open", { name: "drover-jump" }) });

  const addProject = tip(view, t, "inbox-new-space", "Add project", stop(view, t, "inbox-new-space",
    button(t, "inbox-new-space", { icon: `${MOD}/icons/folder-plus.svg`, label: "Add project", size: "sm", surface: "chrome", hot: view.hot === "inbox-new-space" })
      .on_hover(glow(view, "inbox-new-space")).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); openProjects(); }),
    radiusOf("sm"), { enter: () => openProjects() }), { below: true });

  const newMod = props()?.newMenu ?? "new-menu";
  const openNew = () => openOverlay({ mod: newMod, kind: "popup", width: 250, height: 512 });
  const newAgent = tip(view, t, "inbox-new-tab", "New agent", stop(view, t, "inbox-new-tab",
    button(t, "inbox-new-tab", { icon: `${MOD}/icons/square-pen.svg`, label: "New agent", size: "sm", surface: "chrome", hot: view.hot === "inbox-new-tab" })
      .on_hover(glow(view, "inbox-new-tab")).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); openNew(); }),
    radiusOf("sm"), { enter: openNew }), { below: true });

  return h_flex().id("inbox-top").h(32).px(8).gap(4).flex_none().items_center()
    .child(search)
    .child(h_flex().flex_none().items_center()
      .child(tip(view, t, "inbox-scope", "Filter by space", stop(view, t, "inbox-scope", filterBtn, radiusOf("sm"), { enter: () => openScope() }), { off: scopeOpen, hint: "Shift+click to pick several", below: true }))
      .child(addProject)
      .child(newAgent));
}
