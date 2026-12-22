// Drover Artifacts: the Markdown files agents wrote under <config>/work/<project id>/ as a folded tree (left) and a read-only reader (right).
// Listing and reading go through the read-only helper drover-agents/bin/drover-artifacts (the runtime follows symlinks and reads whole files):
// one async scan on open and on Refresh, each file read bounded (256 KB) only when selected. The tree is built in _lib/artifactspage.js and renders
// the rows of open groups only. The reader is the kit's TextView.markdown with raw HTML OFF: a tag in a file shows as text, never as a node. Nothing is written.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, Popover, ScrollHandle } from "gpui-base";
import { theme, exec, home, appHome } from "herdr";
import { sidebarButton } from "./ui.js";
import { loadProjects } from "./io.js";
import { buildIndex, buildPage, readerHead, safeRel, absPath, EMPTY_TEXT, MAX_READ, ORDER_OPTIONS } from "./artifactspage.js";
import { nextIndex } from "./tokenmenu.js";

const ROOT = () => `${home()}/.config/drover-herdr/work`;
const BIN = () => `${appHome()}/mods/drover-agents/bin/drover-artifacts`;
const run = async (args) => { const r = await exec(BIN(), args); if (r.code !== undefined && r.code !== 0) throw new Error(String(r.stderr || r.stdout || `exit ${r.code}`).trim()); return JSON.parse(r.stdout); };

export default class Artifacts extends View {
  init(_props, cx) {
    this.index = null; // the scan, indexed; null until the first scan ends
    this.scanning = false; this.scanError = null; this.scanId = 0;
    this.query = ""; this.order = "newest"; this.only = null; this.pop = null; this.hi = 0;
    this.menuFocus = cx.focus_handle();
    this.menuScroll = ScrollHandle.new();
    this.open = {}; this.more = {}; // group key -> bool, set by clicks (the model's defaults decide the rest)
    this.selected = null; this.text = null; this.error = null; this.truncated = false; this.readId = 0; this.readKey = null;
    this.typing = false;
    this.input = InputState.new({ placeholder: "Filter by name, folder or card id" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.input.on("focus", () => { this.typing = true; });
    this.input.on("blur", () => { this.typing = false; });
    this.refresh(cx);
  }

  // One scan at a time; a newer one wins. The selection stays when its file is still there (and is read again only when it changed), else the reader clears.
  refresh(cx) {
    const id = ++this.scanId;
    this.scanning = true;
    cx.spawn(async (cx) => {
      let list = null, err = null;
      try { list = await run(["scan", "--root", ROOT()]); } catch (e) { err = String(e?.message ?? e); }
      if (id !== this.scanId) return;
      this.scanning = false; this.scanError = err;
      if (list) {
        const before = this.selected ? this.index?.byRel.get(this.selected) : null;
        this.index = buildIndex(list && typeof list === "object" ? list.files : []);
        const now = this.selected ? this.index.byRel.get(this.selected) : null;
        if (this.selected && !now) this.clearReader();
        else if (now && before && (now.mtime !== before.mtime || now.size !== before.size)) this.load(this.selected, cx);
      }
      cx.notify();
    });
  }

  clearReader() { this.selected = null; this.text = null; this.error = null; this.truncated = false; this.readId++; }

  // Only a file of the current scan is ever selected: a path from anywhere else (traversal, absolute, not scanned) does nothing.
  select(rel, cx) {
    if (!safeRel(rel) || !this.index?.byRel.has(rel)) return;
    this.selected = rel;
    this.load(rel, cx);
    cx.notify();
  }

  load(rel, cx) {
    const id = ++this.readId;
    this.text = null; this.error = null; this.truncated = false;
    cx.spawn(async (cx) => {
      let r = null;
      try { r = await run(["read", "--root", ROOT(), rel, "--max", String(MAX_READ)]); } catch { r = null; }
      if (id !== this.readId) return; // a newer selection owns the reader
      if (r && typeof r.text === "string") { this.text = r.text; this.truncated = Boolean(r.truncated); } else this.error = "Could not read this file. It may have moved, or it is not a regular file.";
      cx.notify();
    });
  }

  copyPath(cx) { const p = this.selected && absPath(ROOT(), this.selected); if (p) cx.write_to_clipboard(p); }

  // Reveal the file in the system file manager (macOS Finder; elsewhere its folder). The only command besides the helper; its argument is a checked path.
  async reveal() {
    const p = this.selected && absPath(ROOT(), this.selected);
    if (!p) return;
    const r = await exec("open", ["-R", p]).catch(() => ({ code: 1 }));
    if (r?.code) await exec("xdg-open", [p.slice(0, p.lastIndexOf("/"))]).catch(() => null);
  }

  toggle(key, open, cx) { this.open = { ...this.open, [key]: open }; cx.notify(); }
  showMore(key, cx) { this.more = { ...this.more, [key]: true }; cx.notify(); }

  setPop(key, open, cx, items = []) {
    const next = open ? key : this.pop === key ? null : this.pop;
    if (next === this.pop) return;
    if (next) {
      const current = items.findIndex((item) => item.active);
      this.hi = current >= 0 ? current : 0;
      this.menuFocus.focus();
      this.revealMenu(next, this.hi);
    }
    this.pop = next;
    cx.notify();
  }
  revealMenu(name, index) {
    if (index >= 0) this.menuScroll.scroll_to_item(name === "project" && index > 0 ? index + 1 : index);
  }
  chooseProject(id, cx) { this.only = id; this.pop = null; cx.notify(); }
  chooseOrder(order, cx) { if (ORDER_OPTIONS.some(([id]) => id === order)) this.order = order; this.pop = null; cx.notify(); }

  press(e, cx, fn) { if (e.key === "enter" || e.key === "space") { fn(); cx.notify(); cx.stop_propagation(); } }

  render(cx) {
    const t = theme();
    const names = loadProjects();
    const now = Date.now();
    const pg = this.index ? buildPage(this.index, { projects: names, query: this.query, selected: this.selected, open: this.open, more: this.more, order: this.order, only: this.only, now }) : null;
    const file = this.selected ? this.index?.byRel.get(this.selected) : null;
    const head = file ? readerHead(file, names, now) : null;
    const btn = (id, text, action, o = {}) => div().id(id).role("button").h(32).px(o.px ?? 12).flex_none().flex().items_center().rounded(8).border_1().border_color(t.input).bg(o.bg ?? t.raised)
      .text_size(o.size ?? 13).text_color(t.foreground).cursor_pointer().hover((s) => s.opacity(0.88)).tab_index(0)
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); cx.notify(); }).on_key_down((e, cx) => this.press(e, cx, () => action(cx))).child(text);

    const pad = (level) => 8 + (level - 1) * 16;
    const base = (r, id) => h_flex().id(id).w_full().h(30).flex_none().items_center().gap(6).pr(10).pl(pad(r.level)).rounded(7).cursor_pointer().tab_index(0).hover((s) => s.bg(t.hover));
    const row = (r) => {
      if (r.kind === "group") {
        const go = (cx) => this.toggle(r.key, !r.open, cx);
        return base(r, `row-${r.key}`).role("tree_item").aria_level(r.level).accessibility_label(`${r.name}, ${r.sub}, ${r.open ? "expanded" : "collapsed"}`)
          .on_click((_e, cx) => go(cx)).on_key_down((e, cx) => this.press(e, cx, () => go(cx)))
          .child(div().w(12).flex_none().text_size(10).text_color(t.dim).child(r.open ? "▾" : "▸"))
          .child(div().flex_none().whitespace_nowrap().text_size(13).text_color(t.foreground).when(r.level === 1, (el) => el.font_semibold()).when(r.level !== 1, (el) => el.font_medium()).child(r.name))
          .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).when(r.mono, (el) => el.font_family("JetBrains Mono")).child(r.sub))
          .child(div().flex_1())
          .child(div().flex_none().text_size(11).text_color(t.dim).child(r.meta));
      }
      if (r.kind === "more") {
        return div().id(`more-${r.key}`).role("button").w_full().h(30).flex_none().flex().items_center().pl(pad(r.level) + 18).rounded(7).text_size(12).text_color(t.accent).cursor_pointer().tab_index(0)
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.showMore(r.key, cx)).on_key_down((e, cx) => this.press(e, cx, () => this.showMore(r.key, cx))).child(r.name);
      }
      const go = (cx) => this.select(r.rel, cx);
      return base(r, `row-${r.rel}`).role("tree_item").aria_level(r.level).aria_selected(r.selected).accessibility_label(`${r.name}${r.where ? `, ${r.where}` : ""}, ${r.meta}`)
        .when(r.selected, (el) => el.bg(t.selected).border_1().border_color(t.border)).when(r.dim, (el) => el.opacity(0.7))
        .on_click((_e, cx) => go(cx)).on_key_down((e, cx) => this.press(e, cx, () => go(cx)))
        .child(div().w(12).flex_none())
        .child(h_flex().min_w(0).flex_shrink_1().overflow_hidden().whitespace_nowrap().text_size(13).text_color(r.selected ? t.foreground : t.muted).when(r.mono, (el) => el.font_family("JetBrains Mono").text_size(12))
          .child(div().child(r.pre)).when(Boolean(r.hit), (el) => el.child(div().rounded(3).bg(t.selection).text_color(t.foreground).child(r.hit))).child(div().child(r.post)))
        .when(Boolean(r.where), (el) => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(r.where)))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11).text_color(t.dim).child(r.meta));
    };

    const menuKey = (name, items) => (e, cx) => {
      if (e.key === "escape") { this.setPop(name, false, cx); cx.stop_propagation(); return; }
      if (e.key === "up" || e.key === "down") {
        this.hi = nextIndex(this.hi, items.length, e.key);
        this.revealMenu(name, this.hi);
        cx.notify(); cx.stop_propagation();
      } else if (e.key === "enter" && items[this.hi]) {
        items[this.hi].action(cx);
        cx.stop_propagation();
      }
    };
    const menuBox = (name, id, w, items) => v_flex().id(id).w(w).max_h(300).p(4).rounded(10).bg(t.popover).border_1().border_color(t.input).text_size(13).text_color(t.foreground)
      .track_focus(this.menuFocus).on_key_down(menuKey(name, items));
    const menuRow = (id, label, { active = false, highlight = false, right = null, action }) => h_flex().id(id).role("list_box_option").aria_selected(active).h(30).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
      .when(highlight, (el) => el.aria_active_descendant().bg(t.selected))
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(div().w(14).flex_none().text_color(t.accent).when(active, (el) => el.id(`${id}-active`)).child(active ? "✓" : ""))
      .child(div().flex_1().min_w(0).truncate().whitespace_nowrap().child(label))
      .when(Boolean(right), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).font_family("JetBrains Mono").child(right)));
    const menuRows = (prefix, items) => items.map((item, i) => menuRow(`${prefix}-${item.key}`, item.label, { ...item, highlight: i === this.hi }));
    const chipTrigger = (id, label, open) => div().id(id).role("button").h(32).px(10).flex_none().flex().items_center().rounded(8).border_1().border_color(open ? t.accent : t.input).bg(open ? t.hover : t.raised)
      .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.opacity(0.88)).tab_index(0).child(label);
    const filterPop = (name, trigger, menu, items) => Popover.new(`pop-${name}`).anchor("top_left").open(this.pop === name).on_open_change((v, cx) => this.setPop(name, v, cx, items))
      .track_focus(this.menuFocus)
      .trigger(trigger)
      .content(this.pop === name ? menu().mt(4) : div());

    const scannedProjects = pg?.projectOptions ?? [];
    const projectItems = [
      { key: "all", label: "All projects", active: !this.only, action: (cx) => this.chooseProject(null, cx) },
      ...scannedProjects.map((p) => ({ key: p.id, label: p.name, active: this.only === p.id, right: p.tag, action: (cx) => this.chooseProject(p.id, cx) })),
    ];
    const orderItems = ORDER_OPTIONS.map(([id, label]) => ({ key: id, label, active: this.order === id, action: (cx) => this.chooseOrder(id, cx) }));
    const projectRows = menuRows("project-option", projectItems);
    const projectNote = !pg ? (this.scanning ? "Scanning projects…" : "No scan yet") : scannedProjects.length ? null : "No projects found";
    const projectMenu = () => menuBox("project", "project-menu", 240, projectItems)
      .child(v_flex().id("project-items").gap(1).min_h(0).overflow_y_scrollbar().track_scroll(this.menuScroll)
        .child(projectRows[0])
        .when(projectRows.length > 1, (el) => el.child(div().h(1).my(3).bg(t.border)).children(projectRows.slice(1))))
      .when(Boolean(projectNote), (el) => el.child(div().px(10).h(30).flex().items_center().text_size(12).text_color(t.dim).child(projectNote)));
    const orderMenu = () => menuBox("order", "order-menu", 180, orderItems)
      .child(v_flex().id("order-items").gap(1).min_h(0).overflow_y_scrollbar().track_scroll(this.menuScroll).children(menuRows("order-option", orderItems)));
    const orderLabel = pg?.orderLabel ?? `${ORDER_OPTIONS.find(([id]) => id === this.order)?.[1] ?? ORDER_OPTIONS[0][1]} ▾`;

    const filterField = h_flex().id("filter").role("search").h(34).px(10).gap(8).items_center().rounded(8).border_1().border_color(this.query ? t.accent : t.input).bg(t.raised)
      .child(svg("mods/drover-artifacts/icons/search.svg").size(15))
      .child(Input.new(this.input).flex_1().min_w(0).bg("#00000000").text_size(13).accessibility_label("Filter files"))
      .child(div().flex_none().px(5).rounded(4).border_1().border_color(t.input).text_size(11).text_color(t.dim).font_family("JetBrains Mono").child("/"));

    const stale = pg && this.scanError ? [div().id("scan-error").mx(6).mb(6).p(8).rounded(7).bg(t.raised).text_size(12).text_color(t.blocked).child(`Could not refresh the list: ${this.scanError}. Showing the last scan.`)] : [];
    const treeBody = !pg
      ? [div().id("loading").p(12).text_size(12.5).text_color(t.dim).child(this.scanError ? `Could not scan the work folder: ${this.scanError}` : "Scanning the work folder…")]
      : [...stale, ...(pg.empty ? [div().id("empty").p(12).text_size(12.5).text_color(t.dim).child(EMPTY_TEXT[pg.empty])] : pg.rows.map(row))];

    const list = v_flex().id("files").role("region").accessibility_label("Files").w(400).flex_none().h_full().min_h(0).border_r_1().border_color(t.border).bg(t.background)
      .child(v_flex().flex_none().gap(8).px(14).py(12).border_b_1().border_color(t.border)
        .child(filterField)
        .child(h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
          .child(filterPop("project", chipTrigger("chip-project", pg?.projectLabel ?? "All projects ▾", this.pop === "project"), projectMenu, projectItems))
          .child(filterPop("order", chipTrigger("chip-order", orderLabel, this.pop === "order"), orderMenu, orderItems))
          .child(div().flex_1())
          .child(div().id("count-line").child(pg?.countLine ?? ""))))
      .child(v_flex().id("tree").role("tree").accessibility_label("Markdown files by project").flex_1().min_h(0).overflow_y_scrollbar().gap(1).px(6).pt(6).pb(12).children(treeBody));

    const reader = v_flex().id("reader").role("region").accessibility_label("Reader").flex_1().min_w(0).h_full().min_h(0)
      .child(h_flex().h(52).flex_none().px(24).gap(10).items_center().border_b_1().border_color(t.border)
        .when(Boolean(head), (el) => el
          .children(head.crumbs.flatMap((c, i) => [...(i ? [div().text_color(t.dim).child("/")] : []), div().flex_none().text_size(13).when(i === head.crumbs.length - 1, (x) => x.font_semibold().text_color(t.foreground)).when(i !== head.crumbs.length - 1, (x) => x.text_color(t.muted)).child(c)]))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(`· ${head.when} · ${head.size}`))
          .when(pg?.hiddenByFilter, (x) => x.child(div().flex_none().px(7).py(3).rounded(5).border_1().border_color(t.border).text_size(11).text_color(t.foreground).child("Hidden by the filter"))))
        .child(div().flex_1())
        .when(Boolean(head), (el) => el
          .child(div().flex_none().px(7).py(3).rounded(5).border_1().border_color(t.input).text_size(11).text_color(t.muted).child("Read-only"))
          .child(btn("copy-path", "Copy path", (cx) => this.copyPath(cx), { bg: "#00000000", size: 12 }))
          .child(btn("reveal", "Open in Finder", () => this.reveal(), { bg: "#00000000", size: 12 }))))
      .child(v_flex().id("article").flex_1().min_h(0).overflow_y_scrollbar().px(40).py(28).max_w(900)
        .when(!head, (el) => el.child(div().text_size(13).text_color(t.dim).child(pg?.empty ? "" : "Select a file to read it.")))
        .when(Boolean(head) && this.text == null && !this.error, (el) => el.child(div().text_size(13).text_color(t.dim).child("Loading…")))
        .when(Boolean(this.error), (el) => el.child(div().text_size(13).text_color(t.blocked).child(this.error)))
        .when(this.text != null, (el) => el
          .when(this.truncated, (x) => x.child(div().pb(12).text_size(12).text_color(t.dim).child(`Showing the first ${Math.round(MAX_READ / 1024)} KB of this file.`)))
          .child(div().text_size(14).line_height(1.6).text_color(t.foreground)
            .child(TextView.markdown(`md-${this.selected}`, this.text).raw_html(false).selectable().on_link_click(() => {})))));

    return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "/" && !this.typing) { this.input.focus(); cx.stop_propagation(); } })
      .child(h_flex().h(60).flex_none().px(24).gap(12).items_center().border_b_1().border_color(t.border)
        .child(div().text_size(18).font_semibold().child("Artifacts"))
        .child(div().id("header-count").text_size(12).text_color(t.muted).child(pg?.header ?? (this.scanning ? "Scanning…" : "")))
        .child(div().flex_1())
        .child(btn("refresh", this.scanning ? "Scanning…" : "Refresh", (cx) => this.refresh(cx)))
        .child(sidebarButton(t, "mods/drover-artifacts/icons/clipboard-list.svg")))
      .child(h_flex().flex_1().w_full().min_h(0).child(list).child(reader));
  }
}
