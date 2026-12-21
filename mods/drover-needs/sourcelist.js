// Canonical copy lives in mods/_lib. The Sources page the Jira and GitHub mods share: one page, a GitHub | Jira switch (T-MXTPTGIHA1S).
import { div } from "gpui-kit";
import { v_flex, h_flex, Input, Popup, Toggle } from "gpui-base";
import { theme, shared, setShared, run, layout, props as hostProps } from "herdr";
import { bySource } from "./store.js";
import { load, edit, openUrl, addToBoard } from "./io.js";
import { sidebarButton } from "./ui.js";
import { KEY, STACK, childOf, tabOf, buildSourcesPage, refreshedText, rowOf, isMulti, EMPTY_TEXT } from "./sourcespage.js";

const findNode = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => findNode(c, id)).find(Boolean) ?? null);
// The switch belongs to the full page only: its two blocks in the layout carry props { page: "sources" }. A direct tab, a legacy split or another layout has no such prop, so it shows the source's name and no switch (it has no stack to switch).
export const onPage = () => hostProps()?.page === "sources" && Boolean(findNode(layout(), STACK));
// Show the saved source: the page's stack opens on its first child, so a saved Jira choice selects the Jira child once per view.
export function restoreTab(kind, page) {
  const saved = tabOf(shared(KEY)), stack = findNode(layout(), STACK);
  if (page && saved !== kind && stack.active !== childOf(saved)) run("layout.select", { stack: STACK, child: childOf(saved) });
}
export const goTab = (id) => { setShared(KEY, id); run("layout.select", { stack: STACK, child: childOf(id) }); };
// The count of the other source, read from its saved snapshot.
export const countOf = (snapKey) => (shared(snapKey)?.items ?? []).length;

// view: { mod, kind, counts: {github, jira}, items, at, partial, error, loading, empty, input, onRefresh, restored, extra, inputRight }
// Optional (GitHub only): token(ctx, cx) renders an input token chip, onTokenClick(event, cx), inputRight (elements after the input),
// menu {open, content, onKey(e, cx), onOutside(e, cx)}: a popup under the input. Focus stays in the input; its keys reach onKey
// through a wrapper (Up/Down/Enter/Esc), and a press outside the wrapper calls onOutside. Jira passes none.
const tab = (t, x) => Toggle.new(`tab-${x.id}`).accessibility_label(x.text).pressed(x.on).h(28).px(14).flex().items_center().rounded(6).cursor_pointer().text_size(13)
  .bg(x.on ? t.hover : t.raised).text_color(x.on ? t.foreground : t.muted).on_change((_v, cx) => { goTab(x.id); cx.notify(); }).child(x.text);
// The page header: title, the switch (full page only; else the source's own name), status, Refresh, the Drover sidebar button.
function header(t, pg, kind, { status, refresh, mod, page }) {
  return h_flex().h(60).flex_none().px(24).gap(12).items_center().border_b_1().border_color(t.border)
    .child(div().text_size(18).font_semibold().child(page ? "Sources" : kind === "jira" ? "Jira" : "GitHub"))
    .when(page, (el) => el.child(h_flex().id("source-tabs").p(3).rounded(9).bg(t.raised).border_1().border_color(t.input).children(pg.tabs.map((x) => tab(t, x)))))
    .child(div().flex_1())
    .child(div().text_size(12).text_color(t.muted).child(status))
    .when(Boolean(refresh), (el) => el.child(refresh))
    .child(sidebarButton(t, `mods/${mod}/icons/clipboard-list.svg`));
}
// A source that is switched off keeps the page's switch above its stub, so the enabled companion stays reachable.
export function offSource({ mod, kind, counts, stub, page }) {
  const t = theme();
  return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground).child(header(t, buildSourcesPage({ tab: kind, ...counts }), kind, { status: "", mod, page })).child(div().flex_1().min_h(0).child(stub));
}

export function sourceList(v) {
  const t = theme();
  const tasks = load();
  const now = Date.now();
  const pg = buildSourcesPage({ tab: v.kind, ...v.counts });
  const multi = isMulti(v.kind, v.items);
  const rows = (v.items ?? []).map((item) => rowOf(v.kind, item, bySource(tasks, v.kind, item.id, item.url), now, multi));
  // The artboard's columns as percentages of the table width: Issue 9, Title 45, Labels 16, Updated 10, On board 20; the table scrolls sideways below its minimum.
  const W = { issue: "9%", title: "45%", labels: "16%", updated: "10%", board: "20%" };
  const cell = (w, el) => el.w(w).flex_none().min_w(0).px(12);
  const head = (w, text) => cell(w, div().text_size(12).text_color(t.muted).font_medium()).child(text);
  const mono = (el) => el.text_size(12).text_color(t.muted);
  const button = (id, text, action) => div().id(id).role("button").h(32).px(12).flex_none().flex().items_center().rounded(8).bg(t.raised).border_1().border_color(t.input)
    .text_size(13).text_color(t.foreground).cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => { cx.stop_propagation(); action(); }).child(text);
  const input = Input.new(v.input).h(26).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12)
    .when(Boolean(v.token), (el) => el.token(v.token))
    .when(Boolean(v.onTokenClick), (el) => el.on_token_click(v.onTokenClick));
  const field = v.menu
    ? div().id("filter-field").flex_1().min_w(0).max_w(360).on_key_down(v.menu.onKey).on_mouse_down_out(v.menu.onOutside)
      .child(Popup.new("filter-menu-popup", input.w_full()).anchor("top_left").when(v.menu.open, (el) => el.content(v.menu.content)))
    : input.flex_1().max_w(360);
  const addBtn = (r) => div().id(`a-${r.id}`).h(28).px(10).flex_none().flex().items_center().rounded(6).border_1().border_color(t.input).text_size(12).text_color(t.foreground)
    .cursor_pointer().hover((s) => s.bg(t.raised)).on_click((_e, cx) => { cx.stop_propagation(); addToBoard(v.kind, v.items.find((i) => i.id === r.id), v.tags(v.items.find((i) => i.id === r.id))); }).child("+ Add to board");
  const linked = (r) => div().id(`c-${r.id}`).text_size(13).text_color(t.done).cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); edit(r.linked); }).child(`Linked · ${r.linked}`);
  const row = (r, i) => h_flex().id(`i-${r.id}`).h(42).items_center().text_size(13).cursor_pointer()
    .when(i < rows.length - 1, (el) => el.border_b_1().border_color(t.border)).hover((s) => s.bg(t.hover)).on_click(() => openUrl(r.url))
    .child(cell(W.issue, mono(div().truncate())).child(r.issue))
    .child(cell(W.title, div().truncate()).child(r.title))
    .child(cell(W.labels, div().truncate().text_color(t.muted)).child(r.labels))
    .child(cell(W.updated, div().truncate().text_color(t.muted)).child(r.updated))
    .child(cell(W.board, div()).child(r.linked ? linked(r) : addBtn(r)));
  return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground).text_size(13)
    .child(header(t, pg, v.kind, { status: refreshedText({ at: v.at, loading: v.loading, partial: v.partial, now }), refresh: button("refresh", "Refresh", v.onRefresh), mod: v.mod, page: v.page }))
    .child(h_flex().h(48).flex_none().px(24).gap(8).items_center().border_b_1().border_color(t.border).text_size(12)
      .child(div().text_color(t.dim).child("Query"))
      .child(field)
      .children(v.extra ?? [])
      .children(v.inputRight ?? [])
      .child(div().flex_1())
      .when(Boolean(v.restored), (el) => el.child(div().text_color(t.muted).child("Last filters restored"))))
    .when(Boolean(v.error), (el) => el.child(div().mx(24).mt(8).p(8).rounded(7).bg(t.raised).text_size(12).text_color(t.blocked)
      .child(v.at ? `${v.error} Showing the last good list.` : v.error)))
    .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().px(24).py(16)
      .child(v_flex().id("table-scroll").w_full().overflow_x_scrollbar()
        .child(v_flex().id("table").w_full().min_w(760)
          .child(h_flex().h(28).items_center().border_b_1().border_color(t.border)
            .child(head(W.issue, "Issue")).child(head(W.title, "Title")).child(head(W.labels, v.kind === "github" ? "Labels" : "Type · Status"))
            .child(head(W.updated, "Updated")).child(head(W.board, "On board")))
          .children(rows.map(row))
          .when(rows.length === 0, (el) => el.child(div().id("empty").pt(16).px(12).text_size(12.5).text_color(t.dim)
            .child(v.loading ? "Loading…" : v.at ? v.empty || EMPTY_TEXT[v.kind] : ""))))));
}
