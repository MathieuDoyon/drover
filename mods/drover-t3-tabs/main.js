// Modified for Drover from herdr-t3 (Apache-2.0; see NOTICE).
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, closeOverlay, focused, hc, layout, nextCommand, openOverlay, panes, run, setAgentOrder, settings, shared, spaces, terminals, theme, window } from "herdr";
import { bind, cfg, load as loadCfg } from "./config.js";
import { modSettings } from "./io.js";
import { closePlan, t3View } from "./t3tabs.js";
import { dockOf, dockToggle, dockSettle, shownIn, DROVER, PANEL, PANEL_STACK } from "./dock.js";
import { healNeedsClicks } from "./needsnav.js";
import { button, radiusOf } from "./button.js";
import { detailsAt, detailsFor } from "./details.js";
import { focusRoot, stop, stopsEnd, stopsInit, within } from "./focus.js";
import { litProp } from "./list.js";
import { nameText, named } from "./measured-text.js";
import { openMenu } from "./menu.js";
import { programIcon } from "./program.js";
import { spaceSwitchEntries } from "./space-switch.js";
import { stripAt, stripFades, stripWheel } from "./scroll-strip.js";
import { statusMark } from "./status-mark.js";
import { tab } from "./tab.js";
import { closedKey, picked, picks } from "./t3-state.js";
import { glow, tip } from "./tip.js";
import { hang, opener, popupOpen } from "./trigger.js";
import { focusAgent } from "./zoom.js";

const MOD = "mods/drover-t3-tabs";
const MENU = "drover-t3-menu";
const GAP = 4, MIN = 96, MAX = 144, ACTIVE_MAX = 240, CHROME = 47;
const AGENT_CLOSED = closedKey(MENU), SPACE_CLOSED = closedKey(MENU, "space");
const find = (n, id) => n?.id === id ? n : n?.children?.map((c) => find(c, id)).find(Boolean);
const stopPress = (_e, cx) => cx.stop_propagation();
const enabled = () => cfg("drover-nav", "t3_tabs");
const droverButtonOn = () => cfg("drover-nav", "drover_sidebar_button") !== false;
const rightColumnOn = () => cfg("drover-nav", "right_column") !== false;
const dockNow = () => { const root = layout(); return { drover: shownIn(root, DROVER), panel: shownIn(root, PANEL) }; };
const SHELL = /^-?(zsh|bash|fish|sh|dash|ksh|tcsh|nu)$/;

async function atPrompt(terminal) {
  try {
    const r = await hc(["get", terminal, "--json"]);
    if (r.code !== 0) return false;
    const k = JSON.parse(r.stdout);
    return k.foreground?.pid === k.pid && SHELL.test(k.foreground?.name ?? "");
  } catch { return false; }
}

export default class Tabs extends View {
  init(_props, cx) {
    bind({ shared, modSettings });
    this.tabStrip = {};
    this.nameW = {};
    this.terms = terminals();
    this.pendingClose = null;
    this.closeSerial = 0;
    this.lastDock = null;
    stopsInit(this, cx);
    this.settleDock();
    cx.timer.every(1000, () => this.settleDock());
    cx.timer.every(1000, (tcx) => {
      const next = terminals(), key = (list) => list.map((t) => `${t.address}>${t.parent ?? ""}:${t.state}:${t.status}`).join(",");
      const changed = key(this.terms) !== key(next);
      this.terms = next;
      if (changed) tcx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        let command;
        try { command = await nextCommand(); } catch { return; }
        if (!enabled()) continue;
        if (command === "dock-drover") { this.toggleDock("drover"); cx.notify(); }
        else if (command === "dock-column") { this.toggleDock("column"); cx.notify(); }
        else if (command === "close-tab" || command.startsWith("close-tab:")) this.requestClose("tab", command.slice("close-tab:".length) || focused()?.tab, cx);
        else if (command === "close-pane" || command.startsWith("close-pane:")) this.requestClose("pane", command.slice("close-pane:".length) || focused()?.pane, cx);
        else if (command.startsWith("close-confirmed:")) {
          const pending = this.pendingClose;
          if (pending?.command === command) { this.pendingClose = null; this.requestClose(pending.kind, pending.id, cx, pending); }
        } else if (command === "new" || command.startsWith("new:")) {
          const space = command.slice("new:".length) || spaces().find((s) => s.active)?.id;
          if (space && spaces().some((s) => s.id === space)) run("tab.new", { space });
        }
      }
    });
    for (const mod of ["drover-nav", "drover-tasks"]) cx.spawn(async (cx) => { await loadCfg(mod); cx.notify(); });
  }

  settleDock() {
    if (!enabled()) return;
    const now = dockNow(), dock = dockOf(now);
    for (const [name, args] of dockSettle({ ...now, last: this.lastDock, droverButton: droverButtonOn(), rightColumn: rightColumnOn() })) run(name, args);
    if (dock !== "both") this.lastDock = dock;
    for (const [name, args] of healNeedsClicks(layout())) run(name, args); // the upgrade heal (T-MXWC4G0Q985): idempotent, never a loop
  }

  toggleDock(want) {
    const now = dockNow();
    for (const [name, args] of dockToggle(want, { ...now, view: find(layout(), PANEL_STACK)?.active, droverButton: droverButtonOn(), rightColumn: rightColumnOn() })) run(name, args);
    this.lastDock = want === "drover" ? (now.drover ? null : "drover") : (now.panel ? null : "column");
  }

  resetOrder() {
    if (this.order === undefined) return;
    this.order = undefined;
    setAgentOrder([]);
  }

  close() {
    stopsEnd(this);
    this.resetOrder();
  }

  closeScope(kind, id) {
    const all = panes(), pane = kind === "pane" ? all.find((p) => p.pane === id) : null;
    const tabId = kind === "tab" ? id : pane?.tab;
    if (!tabId) return null;
    const space = spaces().find((s) => s.tabs.some((t) => t.id === tabId));
    if (!space) return null;
    const tabPanes = all.filter((p) => p.tab === tabId);
    return {
      space, tabId, whole: kind === "tab" || tabPanes.length === 1,
      terminals: (kind === "tab" ? tabPanes : [pane]).flatMap((p) => p.terminal ? [p.terminal] : []),
    };
  }

  requestClose(kind, id, cx, approved = null) {
    const scope = this.closeScope(kind, id);
    if (!scope) return;
    const closesSpace = (s) => s.whole && s.space.tabs.length === 1;
    if (approved && approved.space !== scope.space.id) return;
    if (!scope.terminals.length || (approved && scope.terminals.every((a) => approved.terminals.includes(a)) && (!closesSpace(scope) || approved.closesSpace))) {
      this.commitClose(kind, id, scope, cx, Boolean(approved));
      return;
    }
    cx.spawn(async (cx) => {
      const idle = new Set();
      await Promise.all(scope.terminals.map(async (a) => { if (await atPrompt(a)) idle.add(a); }));
      const fresh = this.closeScope(kind, id);
      if (!enabled() || !fresh || fresh.tabId !== scope.tabId || fresh.space.id !== scope.space.id) return;
      const busy = fresh.terminals.filter((a) => !idle.has(a));
      if (!busy.length) { this.commitClose(kind, id, fresh, cx); return; }
      detailsFor(this, null, cx);
      this.overTab = this.hot = null;
      if (this.pendingClose?.overlay) closeOverlay(this.pendingClose.overlay);
      const command = `close-confirmed:${++this.closeSerial}`;
      const overlay = openOverlay({
        mod: "confirm", kind: "dialog", width: 430, height: 152,
        props: {
          title: busy.length === 1 ? "Close terminal?" : `Close ${busy.length} terminals?`,
          detail: `This stops ${busy.length === 1 ? "its running process and clears its history" : "their running processes and clears their histories"}.${closesSpace(fresh) ? " This also closes the space." : ""}`,
          command: { name: `drover-t3-tabs.${command}` },
        },
      });
      this.pendingClose = { kind, id, command, overlay, space: fresh.space.id, terminals: fresh.terminals, closesSpace: closesSpace(fresh) };
      cx.notify();
    });
  }

  commitClose(kind, id, { space, tabId, whole }, cx, confirmed = false) {
    const plan = whole && space.active ? closePlan({ space, closingId: tabId, agents: agents(), terminals: terminals() }) : null;
    const before = picks();
    if (plan?.select) run("tab.select", { id: plan.select });
    if (kind === "tab") run("tab.close", { id, ...(confirmed ? { confirmed: true } : {}) });
    else if (confirmed && whole && space.tabs.length === 1) run("tab.close", { id: tabId, confirmed: true });
    else run("pane.close", { pane: id });
    if (!plan?.payBack.length) return;
    const give = (p) => Promise.resolve(hc(["label", p.address, `herdr.seen=${p.seen}`])).catch(() => {});
    for (const p of plan.payBack) give(p);
    cx.timer.after(700, () => {
      if (picks() !== before || focused()?.tab !== plan.select) return;
      const current = agents(), all = terminals();
      for (const p of plan.payBack) {
        const agent = current.find((a) => a.address === p.address);
        if (agent && agent.status !== "done" && Number(all.find((a) => a.address === p.address)?.turn) === p.seen + 1) give(p);
      }
    });
  }

  rightEnd(t) {
    const dock = dockOf(dockNow());
    let tab = 1;
    const act = (fn) => (el) => el.tab_index(tab++).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") { cx.stop_propagation(); fn(cx); } });
    const toggle = (want) => (cx) => { this.toggleDock(want); cx.notify(); };
    const openActions = (bounds) => openOverlay({
      mod: "drover-tabs", kind: "popup", width: 280,
      ...(bounds ? hang(bounds, 280, { align: "end" }) : {}),
      props: { part: "actions" },
    });
    const icon = (id, label, path, on, onLook, want) => act(toggle(want))(h_flex().id(id).size(30).flex_none().items_center().justify_center().rounded(7).on_mouse_down("left", stopPress)
      .accessibility_label(`${label}, ${on ? "on" : "off"}`)
      .hover((s) => s.bg(t.hover))
      .when(on, (el) => el.border(1).border_color(onLook.border).bg(onLook.bg)))
      .child(svg(path).size(16).text_color(on ? onLook.fg : t.muted));
    const actions = opener(this, { id: "t3-actions", onOpen: openActions })(
      h_flex().id("t3-actions").h(30).px(6).gap(2).flex_none().items_center().rounded(7)
        .hover((s) => s.bg(t.hover)).accessibility_label("Actions").tab_index(tab++)
        .on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") { cx.stop_propagation(); openActions(); } })
        .child(svg(`${MOD}/icons/actions-sheet.svg`).size(16).text_color(t.muted))
        .child(svg(`${MOD}/icons/chevron-down.svg`).size(14).text_color(t.muted)));
    return h_flex().id("t3-right").flex_none().items_center().gap(4)
      .child(actions)
      .when(droverButtonOn() || rightColumnOn(), (el) => el.child(div().id("t3-right-divider").w(1).h(18).mx(4).flex_none().bg(t.border)))
      .when(droverButtonOn(), (el) => el.child(icon("t3-drover", "Drover sidebar", `${MOD}/icons/clipboard-list.svg`, dock === "drover",
        { border: t.accent, bg: t.raised, fg: t.accent }, "drover")))
      .when(rightColumnOn(), (el) => el.child(icon("t3-column", "Files and changes", `${MOD}/icons/panel-right.svg`, dock === "column",
        { border: t.border, bg: t.raised, fg: t.foreground }, "column")));
  }

  render() {
    if (!enabled()) { this.resetOrder(); return div(); }
    this.settleDock();
    const space = spaces().find((s) => s.active);
    if (!space) { this.resetOrder(); return div(); }
    const t = theme(), root = layout(), w = window(), all = agents(), ps = panes();
    const view = t3View({ space, agents: all, terminals: this.terms, last: this.last });
    if (view.viewed) this.last = view.viewed.address;
    const order = spaceSwitchEntries({ space, all: this.terms, every: all, ps, f: focused(), inbox: true })
      .filter((entry) => entry.kind === "agent" && entry.listed).map((entry) => entry.address);
    const key = order.join(",");
    if (key !== this.order) { this.order = key; setAgentOrder(order); }

    const strip = view.strip.map((id) => space.tabs.find((c) => c.id === id));
    const want = (c) => {
      const measure = this.nameW[`t3tab-${c.id}`] ?? 0;
      return Math.max(MIN, Math.min(c.active ? ACTIVE_MAX : MAX, CHROME + measure));
    };
    const widths = strip.map(want);
    const walked = strip.findIndex((c) => within(this, [`t3tab-${c.id}`, `t3tab-${c.id}-close`]));
    const focus = walked >= 0 ? walked : strip.findIndex((c) => c.active);
    const at = stripAt(this.tabStrip, {
      widths, gap: GAP, room: this.room ?? 0, focus, focusKey: strip[focus]?.id ?? "",
      ready: strip.every((c) => this.nameW[`t3tab-${c.id}`] !== undefined),
    });
    const select = (id) => { picked(); run("tab.select", { id }); };
    const item = (c, i) => {
      const p = ps.find((p) => p.tab === c.id && p.terminal) ?? ps.find((p) => p.tab === c.id);
      const a = all.find((a) => a.tab === c.id);
      const label = c.named ? c.name : a?.title || p?.name || c.name || "Terminal";
      const glyph = programIcon(a?.program ?? p?.program, 14, t.muted) ?? svg(`${MOD}/icons/terminal.svg`).size(14).text_color(t.muted);
      const status = c.status ?? a?.status;
      return tab(this, t, `t3tab-${c.id}`, {
        mod: MOD, label, icon: glyph, active: c.active, width: widths[i], slot: true,
        mark: status && statusMark(MOD, t, status, 13), quiet: Boolean(this.drag),
        menu: (cx) => openMenu(this, "tab", { id: c.id, space: space.id }, cx),
        close: (cx) => this.requestClose("tab", c.id, cx), enter: () => select(c.id),
        dragMove: (e, cx) => {
          if (!this.drag || this.drag.over === c.id || !this.drag.from || !e.position) return;
          if (!this.drag.over && Math.hypot(e.position.x - this.drag.from.x, e.position.y - this.drag.from.y) < 6 * settings().zoom) return;
          this.drag.over = c.id;
          cx.notify();
        },
      }, (el) => el
        .when(this.drag?.over === c.id && this.drag.id !== c.id, (el) => el.border_l(1).border_color(t.accent))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          this.drag = { id: c.id, from: e.position, over: null };
          if (e.click_count === 2) run("tab.rename", { id: c.id });
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => {
          const drag = this.drag;
          this.drag = null;
          if (!drag) return;
          if (drag.over && drag.id !== drag.over) run("tab.move", { id: drag.id, index: space.tabs.findIndex((x) => x.id === drag.over) + 1 });
          else select(drag.id);
          cx.notify();
        }));
    };
    const nav = find(root, "nav"), sidebar = find(root, "sidebar");
    const fixed = (n) => n?.hidden ? 0 : n?.size?.px ?? 0;
    const inset = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(8, (root.traffic_lights[0] + 64) / settings().zoom - fixed(nav) - fixed(sidebar)) : 8;
    const control = (id, label, icon, action, on = false) => tip(this, t, id, label, stop(this, t, id,
      button(t, id, { label, icon: `${MOD}/icons/${icon}.svg`, size: "sm", surface: "chrome", on, hot: this.hot === id })
        .on_hover(glow(this, id)).on_mouse_down("left", stopPress).on_click(action), radiusOf("sm"), { enter: action }), { below: true });
    return focusRoot(this, h_flex().size_full().min_w(0).pl(inset).pr(4).gap(8).items_center().bg(t.chrome)
      .on_mouse_up("left", (_e, cx) => { this.drag = null; cx.notify(); })
      .on_hover((on, cx) => { if (!on && this.drag) { this.drag = null; cx.notify(); } })
      .child(this.crumb(t, space, view, all.find((a) => a.address === view.viewed?.address)?.program))
      .child(h_flex().id("t3-strip").relative().flex_1().min_w(0).h_full().overflow_hidden().items_center()
        .on_size_change((s, cx) => {
          const room = s.width / settings().zoom;
          if (room !== this.room) { this.room = room; cx.notify(); }
        })
        .on_scroll_wheel((e, cx) => { if (this.tabStrip.over > 0) { stripWheel(this.tabStrip, e); cx.stop_propagation(); cx.notify(); } })
        .child(h_flex().id("t3-strip-content").flex_none().h_full().items_center().gap(GAP).ml(-at).children(strip.map(item)))
        .children(stripFades(t.chrome, this.tabStrip)))
      .child(control("t3tab-new", "New tab", "plus", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .child(this.rightEnd(t))
      .when(Boolean(w?.buttons), (el) => el.child(control("close-window", "Close window", "x", () => run("window.close")))));
  }

  crumb(t, space, { viewed, parent, viewedTab }, program) {
    const lit = (id, stamp) => popupOpen(this, id, stamp);
    const sep = () => div().flex_none().text_color(t.dim).child("/");
    const draw = (id, label, leading, kind, target, stamp, width) => {
      const on = lit(id, stamp), hot = this.hot === id || within(this, [id]);
      const onOpen = (bounds) => openOverlay({
        mod: MENU, kind: "popup", width,
        ...hang(bounds, width, { align: "start" }), props: { tab: kind, target, ...litProp(!bounds) },
      });
      const el = h_flex().id(id).h(24).px(4).gap(4).rounded(6).min_w(0).items_center()
        .role("button").accessibility_label(label)
        .text_color(kind === "agent" || on || hot ? t.foreground : t.muted)
        .when(on, (e) => e.bg(t.raised))
        .when(Boolean(leading), (e) => e.child(leading))
        .child(nameText(this, id, label, { size: 14, weight: "medium" }))
        .when(kind === "agent", (e) => e.child(div().flex_none().opacity(on || hot ? 1 : 0.5)
          .child(svg(`${MOD}/icons/chevron-down.svg`).size(14).text_color(t.muted))));
      const wired = opener(this, { id, closed: stamp, onOpen, press: (_e, cx) => detailsFor(this, null, cx) })(el)
        .on_mouse_down("right", (_e, cx) => openMenu(this, kind === "space-switch" ? "space" : kind, target, cx));
      return stop(this, t, id, named(this, t, id, label, wired, {
        onHover: (hot, cut, cx) => { glow(this, id)(hot, cx); detailsFor(this, hot && cut && !on ? id : null, cx); },
        onMove: (e) => detailsAt(this, id, e),
      }), 6, { enter: () => { if (!lit(id, stamp)) onOpen(); } });
    };
    const project = space.name || "Space";
    const chip = div().id("crumb-chip").size(16).flex_none().rounded(4).items_center().justify_center().bg(t.raised)
      .text_size(10).text_color(t.foreground).child(Array.from(project)[0].toUpperCase());
    return h_flex().id("crumb").gap(6).min_w(0).max_w(360).items_center()
      .child(draw("crumb-project", project, chip, "space-switch", { id: space.id }, SPACE_CLOSED, 280))
      .when(Boolean(parent), (el) => el.child(sep()).child(h_flex().id("crumb-parent").min_w(0)
        .role("button").accessibility_label(parent.name).text_color(t.muted).on_mouse_down("left", stopPress)
        .on_click(() => { picked(); focusAgent(parent.address); })
        .child(nameText(this, "crumb-parent", parent.name, { size: 14 }))))
      .when(Boolean(viewed), (el) => el.child(sep()).child(draw("crumb-agent", viewed.name,
        programIcon(program, 14, t.muted) ?? svg(`${MOD}/icons/terminal.svg`).size(14).text_color(t.muted),
        "agent", { address: viewed.address }, AGENT_CLOSED, 220)))
      .when(Boolean(viewedTab && space.tabs.some((c) => c.id === viewedTab && c.active)), (el) => el.child(
        button(t, `close-${viewedTab}`, { label: "Close tab", icon: `${MOD}/icons/x.svg`, size: "tiny", surface: "chrome", hot: this.hot === `close-${viewedTab}` })
          .on_hover(glow(this, `close-${viewedTab}`)).on_mouse_down("left", stopPress)
          .on_click((_e, cx) => { cx.stop_propagation(); this.requestClose("tab", viewedTab, cx); })));
  }
}
