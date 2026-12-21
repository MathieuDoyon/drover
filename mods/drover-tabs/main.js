// Drover Tabs: capsule tabs with agent status, the Tasks column toggle, and TR1 right-column / actions parts.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, run, exec, openOverlay, closeOverlay, props, theme, window, layout, settings, shared, setShared } from "herdr";
import { bind, cfg, isEnabled, load as loadCfg } from "./config.js";
import { modSettings } from "./io.js";
import { DROVER, PANEL, PANEL_STACK, PANEL_TABS, shownIn } from "./dock.js";
import { healNeedsClicks } from "./needsnav.js";
import { ACTIONS_KEY, actionsFor, addAction, removeAction, actionTabArgs, reviewCommands } from "./actions.js";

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
    bind({ shared, modSettings });
    this.part = props()?.part ?? null;
    if (this.part) { cx.spawn(async (cx) => { await loadCfg("drover-nav"); cx.notify(); }); return; }
    cx.spawn(async (cx) => { await loadCfg("drover-tasks"); cx.notify(); });
    this.pressed = null; // index of the tab pressed; release on another tab moves it there
    this.scroll = ScrollHandle.new();
    // The upgrade heal (T-MXWC4G0Q985): hidden blocks never start, so Room and Tasks cannot heal themselves — the visible bar does it.
    // Idempotent (it only commands what the state is not): the 1 s repeat costs nothing and can never loop or fight a deliberate state.
    const heal = () => { for (const [cmd, args] of healNeedsClicks(layout())) run(cmd, args); };
    heal();
    cx.timer.every(1000, heal);
  }

  render() {
    if (this.part === "actions") return this.actionsMenu();
    if (this.part === "panel-tabs") return this.panelTabs();
    if (this.part) return div();
    return this.capsuleBar();
  }

  close() {
    this.actionName?.release?.();
    this.actionCmd?.release?.();
  }

  // The actions popup (props part "actions"): machine, Open in Finder, saved per-space actions, + Add action, and Review (Changes panel).
  actionsMenu() {
    const t = theme();
    const space = spaces().find((p) => p.active);
    const machine = space?.machine ?? null;
    const done = () => { const id = props()?.overlay; if (id) closeOverlay(id); };
    const local = !machine && Boolean(space?.folder);
    const fail = (why, cx) => { this.openError = `Could not open the folder: ${String(why || "unknown error").trim().split("\n")[0]}`; cx.notify(); };
    // The open runs in a spawned task: the event's context ends with the handler, so a failure repaints with the task's own (acx).
    const open = (cx) => cx.spawn(async (acx) => {
      let r;
      try { r = await exec("open", [space.folder]); } catch (e) { return fail(e?.message ?? e, acx); }
      if (r?.code === 0) done(); else fail(r?.stderr || `exit ${r?.code}`, acx);
    });
    let tab = 1;
    const row = (id) => h_flex().id(id).h(30).px(10).gap(10).items_center().flex_none().rounded(6).text_size(13).text_color(t.foreground);
    const interactive = (fn) => (el) => el.hover((s) => s.bg(t.hover)).tab_index(tab++)
      .on_click((_e, cx) => { cx.stop_propagation(); return fn(cx); })
      .on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") { cx.stop_propagation(); return fn(cx); } });

    const machineRow = h_flex().id("act-machine").h(32).px(10).gap(10).items_center().flex_none().text_size(13).text_color(t.foreground)
      .child(svg("mods/drover-tabs/icons/monitor.svg").size(14).text_color(t.muted))
      .child(div().flex_1().truncate().child(machine ?? "this Mac"))
      .child(svg("mods/drover-tabs/icons/folder.svg").size(14).text_color(t.muted));

    const finder = row("act-finder").when(local, interactive(open))
      .when(!local, (el) => el.text_color(t.dim))
      .child(div().flex_1().truncate().child("Open in Finder"));

    const saved = actionsFor(shared(ACTIONS_KEY), space);
    const runSaved = (a) => () => { run("tab.new", actionTabArgs(space, a)); done(); };
    const removeSaved = (id) => (cx) => { setShared(ACTIONS_KEY, removeAction(shared(ACTIONS_KEY), space, id)); cx.notify(); };
    const savedRows = saved.map((a) => interactive(runSaved(a))(row(`act-run-${a.id}`))
      .child(div().flex_1().truncate().child(a.name))
      .child(interactive(removeSaved(a.id))(h_flex().id(`act-rm-${a.id}`).size(20).flex_none().items_center().justify_center().rounded(4)
        .accessibility_label(`Remove ${a.name}`)).hover((s) => s.bg(t.raised))
        .child(svg("mods/drover-tabs/icons/x.svg").size(12).text_color(t.dim))));

    const cancelAdd = (cx) => { this.adding = false; this.formError = null; cx.notify(); };
    const saveAdd = (cx) => {
      const sp = spaces().find((p) => p.active);
      const r = addAction(shared(ACTIONS_KEY), sp, { name: this.actionName?.value() ?? "", command: this.actionCmd?.value() ?? "" });
      if (!r.ok) { this.formError = r.error; cx.notify(); return; }
      setShared(ACTIONS_KEY, r.store);
      this.adding = false;
      this.formError = null;
      cx.notify();
    };
    const startAdd = (cx) => {
      if (!this.actionName) {
        this.actionName = InputState.new({ placeholder: "Name (e.g. Tests)" });
        this.actionName.on("submit", () => this.actionCmd?.focus());
      }
      if (!this.actionCmd) {
        this.actionCmd = InputState.new({ placeholder: "Command (e.g. npm test)" });
        this.actionCmd.on("submit", (_e, c) => saveAdd(c));
      }
      this.actionName.set_value("");
      this.actionCmd.set_value("");
      this.formError = null;
      this.adding = true;
      this.actionName.focus();
      cx.notify();
    };

    const addRow = interactive(startAdd)(row("act-add"))
      .child(svg("mods/drover-tabs/icons/plus.svg").size(16).text_color(t.foreground))
      .child(div().flex_1().truncate().child("Add action"));

    const addForm = this.adding ? v_flex().id("act-add-form").px(8).py(6).gap(6).flex_none().rounded(6).bg(t.surface)
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); cancelAdd(cx); } })
      .child(Input.new(this.actionName).h(26).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground))
      .child(Input.new(this.actionCmd).h(26).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground))
      .when(Boolean(this.formError), (el) => el.child(div().id("act-form-error").text_size(11).text_color(t.blocked).child(this.formError)))
      .child(h_flex().gap(6).justify_end()
        .child(interactive(cancelAdd)(h_flex().id("act-cancel").h(24).px(8).items_center().rounded(5).text_size(12).text_color(t.muted).child("Cancel")))
        .child(interactive(saveAdd)(h_flex().id("act-save").h(24).px(10).items_center().rounded(5).bg(t.solid).text_size(12).text_color(t.solid_foreground).child("Add")))) : null;

    const divider = div().id("act-divider").h(1).my(4).flex_none().bg(t.border);

    const hasGit = Boolean(space?.branch);
    const rightColumn = cfg("drover-nav", "right_column") !== false;
    const canReview = hasGit && rightColumn;
    const reviewTip = !hasGit ? "No git branch" : !rightColumn ? "Right column off" : "";
    const openReview = () => {
      const root = layout();
      for (const [cmd, args] of reviewCommands({ drover: shownIn(root, DROVER), panel: shownIn(root, PANEL), rightColumn, hasGit })) run(cmd, args);
      done();
    };
    const reviewRow = row("act-review")
      .accessibility_label(canReview ? "Review" : `Review, unavailable: ${reviewTip}`)
      .when(canReview, interactive(openReview))
      .when(!canReview, (el) => el.text_color(t.dim))
      .child(div().flex_1().truncate().child("Review"))
      .when(!canReview, (el) => el.child(div().text_size(11).text_color(t.dim).child(reviewTip)))
      .when(canReview, (el) => el.child(svg("mods/drover-tabs/icons/chevron-right.svg").size(14).text_color(t.muted)));

    return v_flex().size_full().p(6).gap(1).bg(t.popover).border(1).border_color(t.border).rounded(10)
      .child(machineRow)
      .child(finder)
      .when(Boolean(this.openError), (el) => el.child(div().id("act-error").px(10).py(4).text_size(12).text_color(t.blocked).child(this.openError)))
      .when(savedRows.length > 0, (el) => el.child(v_flex().id("act-saved-list").max_h(240).overflow_y_scroll().gap(1).children(savedRows)))
      .child(addRow)
      .when(Boolean(addForm), (el) => el.child(addForm))
      .child(divider)
      .child(reviewRow);
  }

  // The selector above the right column (props part "panel-tabs"): Files | Changes, as the artboard's segmented control.
  panelTabs() {
    const t = theme();
    const active = find(layout(), PANEL_STACK)?.active ?? PANEL_TABS[0];
    const stop = (_e, cx) => cx.stop_propagation();
    const pick = (id) => (cx) => { run("layout.select", { stack: PANEL_STACK, child: id }); cx.notify(); };
    let tab = 1;
    const seg = (id) => h_flex().id(`seg-${id}`).h(28).px(12).flex_none().items_center().rounded(6).text_size(13)
      .accessibility_label(`${id[0].toUpperCase()}${id.slice(1)}${id === active ? ", selected" : ""}`)
      .text_color(id === active ? t.foreground : t.muted).when(id === active, (el) => el.bg(t.raised)).hover((s) => s.bg(id === active ? t.raised : t.hover))
      .on_mouse_down("left", stop).tab_index(tab++)
      .on_click((_e, cx) => { cx.stop_propagation(); pick(id)(cx); })
      .on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") { cx.stop_propagation(); pick(id)(cx); } })
      .child(`${id[0].toUpperCase()}${id.slice(1)}`);
    return h_flex().id("panel-head").size_full().px(10).gap(4).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .children(PANEL_TABS.map(seg));
  }

  capsuleBar() {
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
