// Drover Needs you: the page of the cards that wait for the owner, oldest first, all projects (no filters). One of the three pages of the
// `drover` column (Room, Tasks, Needs you; see _lib/needsnav.js). The cache is derived in init and by a 1 s timer, never in render.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, theme, shared, spaces, panes } from "herdr";
import { loadProjects, startNeeds, edit, watchWakes, watchInbox, pick, resumeSquad, dismissNeed, restoreNeed, removeWake, retryWakeNow, sendHelp, settleItem, snoozeItem, unsettleItem, markUnreadItem } from "./io.js";
import { sectionsOf, settlePatch, snoozePatch, markUnreadPatch, SNOOZE_PRESETS, agoOf } from "./inbox.js";
import { projectOf } from "./store.js";
import { runPage } from "./needsnav.js";

export default class Needs extends View {
  init(_props, cx) {
    watchInbox(cx); // the CLI inbox needs a reader while this page is the only one open (T-MWXS8V0B2HJ); the seen list stops a double apply with Tasks, Board, Wakeups
    watchWakes(cx); // a cold persisted Needs page may be the only open view: it delivers/expires wakeups itself (the "sending" claim stops a double send)
    this.showHidden = false; // the Dismissed list
    this.sendFor = null; // key of the row whose "send to agent" picker is open
    this.hoverKey = null; // the row under the pointer: it shows Settle and the Snooze clock
    this.menuFor = null; // key of the row whose menu (Settle, Snooze, Mark unread) is open
    this.snoozeFor = null; // key of the row whose Snooze presets are open
    this.shelves = { working: false, snoozed: false, settled: false }; // the folded shelves; all folded at first
    this.settledSteps = 0; // the Settled shelf shows 10, then 25 more per step
    this.focus = cx.focus_handle(); // the page holds the keyboard: Up/Down walk `order`, Enter and Space act, Escape closes a menu
    this.order = []; // the stops of the last render, in screen order: { id, row, f }
    this.cursor = null; // the id of the stop the keyboard is on
    this.enterMenu = false; // a menu or the presets just opened from the keyboard: the cursor moves to its first entry
    this.cache = startNeeds(cx); // no remote watch: a remote card's agent is cleared on load, so it never waits on the owner
  }

  // Back to Room + Tasks, then the card: its live agent in Room, else the card editor (a remote card: the read-only view).
  openItem(item) {
    if (item.woke) unsettleItem(item); // looking at a woken row ends its Woke mark (the stale snooze label goes)
    if (item.kind === "wake") return this.openWakeups();
    if (item.kind === "agent") return run("agent.focus", { terminal: item.address });
    this.open(this.cache.get().byId.get(item.key));
  }

  open(task) {
    runPage(run, "room");
    if (!task.remote && task.agent && this.cache.get().agentAddrs.has(task.agent)) run("agent.focus", { terminal: task.agent });
    else this.openCard(task);
  }

  // The card editor itself (a remote card: the read-only view), whatever its agent does.
  openCard(task) {
    if (task.remote) edit(task.id, undefined, undefined, undefined, undefined, task);
    else edit(task.id);
  }

  // A failed wakeup: its screen (the Wakeups tab if it is open, else a new one), where the owner re-schedules or deletes it.
  openWakeups() {
    const tab = spaces().find((p) => p.active)?.tabs.find((x) => panes().some((p) => p.tab === x.id && p.mod === "drover-wakeups"));
    if (tab) run("tab.select", { id: tab.id });
    else run("tab.new", { name: "Wakeups", mod: "drover-wakeups" });
  }

  // Button handlers: the click stops at the button (the row click would open the card).
  // `c` is the click's own context: valid for this call only. Work that awaits runs in c.spawn, and only the context it hands over (acx) is used after an await.
  act(c, f) { c.stop_propagation(); this.focus.focus(); f(c); c.notify(); }
  // Keyboard: Up/Down move the cursor over the stops of the last render; Enter or Space acts on it; Escape closes an open menu or the presets and goes back to its row.
  key(e, c) {
    const k = e.key, i = this.order.findIndex((o) => o.id === this.cursor), n = this.order.length;
    if (k === "down" || k === "up") {
      if (n) this.cursor = this.order[i < 0 ? (k === "down" ? 0 : n - 1) : (i + (k === "down" ? 1 : n - 1)) % n].id;
    } else if ((k === "enter" || k === "space" || k === " ") && i >= 0) {
      this.order[i].f(c);
    } else if (k === "escape" && (this.menuFor || this.snoozeFor)) {
      this.cursor = `needact-menu-${this.menuFor ?? this.snoozeFor}`; this.menuFor = null; this.snoozeFor = null;
    } else return;
    c.stop_propagation(); c.notify();
  }
  resume(id, c) { c.spawn(async (acx) => { try { await resumeSquad(id, { focus: true }); } finally { acx.notify(); } }); } // resumeSquad refuses and notifies by itself
  send(address, task, reason, c) { this.sendFor = null; c.spawn(async (acx) => { try { await sendHelp(address, task, reason); } finally { acx.notify(); } }); }

  render() {
    const t = theme();
    const v = this.cache.get(); // memory only
    const now = Date.now();
    const projects = loadProjects();
    const sec = sectionsOf(v.rowItems, now, { settledSteps: this.settledSteps }); // Active, Working, Snoozed, Settled (inbox.js)
    const cursorRow = this.order.find((o) => o.id === this.cursor)?.row ?? null;
    const order = this.order = [];
    let rowKey = null;
    const stop = (id, f, row = rowKey) => { order.push({ id, row, f }); return this.cursor === id; };
    // A control: role, accessible name, and a stop of the keyboard cursor. `label` may be an element (an icon).
    const btn = (id, label, tip, f) => {
      const on = stop(id, (c) => this.act(c, f));
      return div().id(id).role("button").accessibility_label(tip).h(20).px(7).flex_none().flex().items_center().rounded(5).text_size(11).text_color(t.muted).cursor_pointer()
        .hover((x) => x.bg(t.raised).text_color(t.foreground)).when(on, (el) => el.aria_active_descendant().bg(t.raised).text_color(t.foreground)).tooltip(tip).on_click((_e, c) => this.act(c, f)).child(label);
    };
    const icon = (name, px = 14) => svg(`mods/drover-needs/icons/${name}.svg`).size(px).flex_none();
    const dot = () => div().w(7).h(7).flex_none().rounded(4).bg(t.blocked);
    const wakeRow = (a) => h_flex().id(`needhid-${a.key}`).min_h(44).px(10).py(5).gap(8).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => this.openWakeups())
      .child(dot())
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(12.5).child(a.wake.name || `Wakeup for ${a.wake.target}`))
        .child(div().truncate().text_size(10.5).text_color(t.dim).child([a.reason, a.wake.target, a.wake.reason].filter(Boolean).join(" · "))))
      .child(btn(`needact-restore-${a.key}`, "Restore", "Show it again", () => restoreNeed(a.key)));
    const picker = (a, task) => v_flex().id(`needact-send-list-${a.key}`).pl(25).pb(4).gap(1)
      .children([...v.live.keys()].filter((ad) => v.agentAddrs.has(ad)).map((ad) => btn(`needact-send-to-${a.key}-${ad}`, `${ad} · ${v.live.get(ad)?.status ?? ""}`, "Send the card to this agent", (c) => this.send(ad, task, a.reason, c)))
        .concat(v.agentAddrs.size ? [] : [div().text_size(10.5).text_color(t.dim).child("No live agent")]));
    // The Dismissed list: the row as it was (the owner brings it back with Restore).
    const hiddenRow = (a) => {
      if (a.kind === "wake") return wakeRow(a);
      const id = a.key, task = v.byId.get(id);
      return h_flex().id(`needhid-${id}`).min_h(44).px(10).py(5).gap(8).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click(() => this.open(task))
        .child(dot())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(12.5).child(task.title))
          .child(div().truncate().text_size(10.5).text_color(t.dim).child([a.reason, task.id, projectOf(task, projects)?.name, task.remote?.machine].filter(Boolean).join(" · "))))
        .child(btn(`needact-restore-${id}`, "Restore", "Show it again", () => restoreNeed(id)));
    };

    // ---- the rows of artboard B (Agents.dc.html :38-52): project line, name, sub line with the menu ----
    const needs = (it) => it.state === "need" || it.state === "blocked";
    const STATE = { need: ["Needs you", "#f5b544"], blocked: ["Needs you", "#f5b544"], working: ["Working", "#4ade80"], done: ["Done", "#a2a2ab"], idle: ["Idle", "#8e8e98"] };
    const labelOf = (it) => it.kind === "agent" ? it.space : it.kind === "wake" ? "Wakeups" : projectOf(v.byId.get(it.key), projects)?.name ?? "";
    const mark = (name) => div().w(16).h(16).flex_none().flex().items_center().justify_center().rounded(4).bg("#24332a").text_color("#8fd5a6").text_size(10).font_semibold()
      .child(String(name || "?").slice(0, 1).toUpperCase());
    const lit = (key) => this.hoverKey === key || this.menuFor === key || this.snoozeFor === key || cursorRow === key;
    const canSnooze = (it) => Boolean(snoozePatch(it, now + 1, now));
    // A popup that just opened takes the cursor BEFORE any row is drawn, so the first tree has one highlighted stop and one active descendant.
    if (this.enterMenu) {
      const key = this.menuFor ?? this.snoozeFor, it = v.rowItems.find((x) => x.key === key);
      const first = !it ? null : this.snoozeFor === key ? (SNOOZE_PRESETS(now).length ? `needact-snooze-at-${key}-0` : null)
        : settlePatch(it, now) ? `needmenu-settle-${key}` : canSnooze(it) ? `needmenu-snooze-${key}` : markUnreadPatch(it) ? `needmenu-unread-${key}` : it.kind !== "wake" ? `needmenu-room-${key}` : null;
      if (first) this.cursor = first;
      this.enterMenu = false;
    }
    const itemFacts = (it) => {
      if (it.kind === "agent") return { title: it.title, sub: [it.app, it.address].filter(Boolean).join(" · ") };
      if (it.kind === "wake") return { title: it.wake.name || `Wakeup for ${it.wake.target}`, sub: [it.reason, it.wake.target, it.wake.reason].filter(Boolean).join(" · ") };
      const task = v.byId.get(it.key);
      return { title: task.title, sub: [it.reason, task.id, task.remote?.machine].filter(Boolean).join(" · ") };
    };
    // The buttons a card or a wakeup always had (Resume, Start, Focus, Send, Retry, Remove, Dismiss).
    const oldButtons = (it) => {
      const id = it.key;
      if (it.kind === "agent") return [btn(`needact-focus-${id}`, "Focus", "Show its terminal", () => run("agent.focus", { terminal: it.address }))];
      if (it.kind === "wake") return [btn(`needact-wake-retry-${it.wake.id}`, "Retry", "Schedule it again now", () => retryWakeNow(it.wake.id)),
        btn(`needact-wake-rm-${it.wake.id}`, "Remove", "Delete the wakeup", () => removeWake(it.wake.id)), btn(`needact-dismiss-${id}`, "Dismiss", "Hide it until its reason changes", () => dismissNeed(it))];
      const task = v.byId.get(id), local = !task.remote, live = task.agent && v.agentAddrs.has(task.agent);
      const out = [];
      if (local && it.gone) out.push(btn(`needact-resume-${id}`, "Resume", "Reopen the gone squad", (c) => this.resume(task.id, c)), btn(`needact-start-${id}`, "Start", "Start a new agent on the card", () => pick(task.id)));
      if (!it.gone && live) out.push(btn(`needact-focus-${id}`, "Focus", "Show its terminal", () => run("agent.focus", { terminal: task.agent })));
      if (local) out.push(btn(`needact-send-${id}`, "Send", "Ask a live agent to help", () => { this.sendFor = this.sendFor === id ? null : id; }));
      out.push(btn(`needact-dismiss-${id}`, "Dismiss", "Hide it until its reason changes", () => dismissNeed(it)));
      return out;
    };
    // An entry of the framed popup (menu or presets): 30 px, 13 px, a stop of the keyboard cursor.
    const entry = (id, label, tip, f, trail) => {
      const on = stop(id, (c) => this.act(c, f));
      return h_flex().id(id).role("menu_item").accessibility_label(tip).h(30).px(10).gap(10).items_center().rounded(6).text_size(13).text_color(t.foreground).cursor_pointer()
        .hover((x) => x.bg(t.raised)).when(on, (el) => el.aria_active_descendant().bg(t.raised)).on_click((_e, c) => this.act(c, f))
        .child(label).when(Boolean(trail), (el) => el.child(div().flex_1()).child(trail));
    };
    const frame = (id, name) => v_flex().id(id).role("menu").accessibility_label(name).w(250).p(6).ml(25).mb(4).rounded(10).bg(t.popover).border_1().border_color(t.input);
    const sep = (n, key) => div().id(`needmenu-sep-${n}-${key}`).h(1).my(4).bg(t.raised);
    const itemRow = (it, where) => {
      const { title, sub } = itemFacts(it), key = it.key, parked = where === "settled" || where === "snoozed";
      rowKey = key;
      const presets = SNOOZE_PRESETS(now);
      const rowOn = stop(`need-${key}`, () => this.openItem(it));
      const [word, color] = STATE[it.state];
      const age = agoOf(it.since, now);
      const buttons = parked ? [btn(`needact-unsettle-${key}`, where === "settled" ? "Unsettle" : "Unsnooze", "Bring it back to the list", () => unsettleItem(it))]
        : [...(lit(key) && settlePatch(it, now) ? [btn(`needact-settle-${key}`, "Settle", "Done until something new happens", () => settleItem(it))] : []),
          ...(lit(key) && canSnooze(it) ? [btn(`needact-snooze-${key}`, icon("clock"), "Snooze", () => { this.snoozeFor = this.snoozeFor === key ? null : key; this.menuFor = null; this.enterMenu = true; })] : []),
          ...(where === "active" ? oldButtons(it) : [])];
      const menuBtn = btn(`needact-menu-${key}`, icon("ellipsis", 16), `Options for ${title}`, () => { this.menuFor = this.menuFor === key ? null : key; this.snoozeFor = null; this.enterMenu = this.menuFor === key; });
      const line = v_flex().id(`need-${key}`).px(10).py(8).gap(3).rounded(10).cursor_pointer().hover((s) => s.bg(t.hover)).when(rowOn, (el) => el.aria_active_descendant().bg(t.hover))
        .role("list_item").accessibility_label(`${title}, ${it.woke ? "woke, " : ""}${word}`)
        .on_hover((h, c) => { if (h) this.hoverKey = key; else if (this.hoverKey === key) this.hoverKey = null; c.notify(); })
        .on_click(() => { this.focus.focus(); this.cursor = `need-${key}`; this.openItem(it); })
        .child(h_flex().items_center().gap(6).text_size(12).text_color("#a2a2ab")
          .child(mark(labelOf(it))).child(div().truncate().child(labelOf(it))).child(div().flex_1())
          .child(div().text_color(color).child(it.woke ? `Woke · ${word}` : word))
          .when(Boolean(age), (el) => el.child(div().text_color("#8e8e98").child(age))))
        .child(div().truncate().text_size(14).font_semibold().text_color(t.foreground).child(title))
        .child(h_flex().items_center().text_size(12).text_color("#8e8e98").gap(2)
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color("#8e8e98").child(sub))
          .children(buttons).child(menuBtn));
      const extra = [];
      if (this.menuFor === key) {
        const room = () => { runPage(run, "room"); };
        extra.push(frame(`needmenu-${key}`, `Options for ${title}`)
          .when(Boolean(settlePatch(it, now)), (el) => el.child(entry(`needmenu-settle-${key}`, "Settle", "Done until something new happens", () => { this.menuFor = null; settleItem(it); })))
          .when(canSnooze(it), (el) => el.child(entry(`needmenu-snooze-${key}`, "Snooze", "Choose when it comes back", () => { this.menuFor = null; this.snoozeFor = key; this.enterMenu = true; }, icon("chevron-right", 12))))
          .when(Boolean(markUnreadPatch(it)), (el) => el.child(entry(`needmenu-unread-${key}`, "Mark unread", "Show it as unread again", () => { this.menuFor = null; markUnreadItem(it); })))
          .when(it.kind !== "wake", (el) => el.child(sep(1, key)).child(entry(`needmenu-room-${key}`, "Open room", "Show the room", () => { this.menuFor = null; room(); })))
          .when(it.kind === "card", (el) => el.child(entry(`needmenu-card-${key}`, `Open card ${key}`, "Open the card", () => { this.menuFor = null; this.openCard(v.byId.get(key)); }))));
      }
      if (this.snoozeFor === key) {
        extra.push(frame(`needsnooze-${key}`, `Snooze ${title}`)
          .children(presets.map((p, i) => entry(`needact-snooze-at-${key}-${i}`, p.label, `Snooze ${p.label}`, () => { this.snoozeFor = null; snoozeItem(it, p.at); }))));
      }
      if (where === "active" && it.kind === "card" && !v.byId.get(key).remote && this.sendFor === key) extra.push(picker(it, v.byId.get(key)));
      return extra.length ? v_flex().child(line).children(extra) : line;
    };
    const shelf = (name, label, n, rows, more) => { // rows: a function, so a folded shelf builds nothing
      if (n === 0) return null;
      rowKey = `shelf-${name}`;
      const toggle = () => { this.shelves[name] = !this.shelves[name]; };
      const on = stop(`needs-shelf-${name}`, (c) => this.act(c, toggle));
      return v_flex().id(`needs-shelf-box-${name}`)
        .child(h_flex().id(`needs-shelf-${name}`).role("button").accessibility_label(`${label} shelf, ${n}, ${this.shelves[name] ? "open" : "folded"}`).h(26).px(10).items_center().gap(6).cursor_pointer().text_size(11).text_color(t.muted)
          .hover((s) => s.bg(t.hover)).when(on, (el) => el.aria_active_descendant().bg(t.raised)).on_click((_e, c) => this.act(c, toggle))
          .child(icon(this.shelves[name] ? "chevron-down" : "chevron-right", 12)).child(label).child(div().flex_1()).child(String(n)))
        .when(this.shelves[name], (el) => el.children(rows()).when(more > 0, (e2) => { rowKey = `shelf-${name}`; return e2.child(btn("needs-settled-more", `Show ${more} more`, "Show more settled rows", () => { this.settledSteps += 1; })); }));
    };
    const dismissedN = v.hidden.length;
    const list = [
      ...(sec.active.length ? sec.active.map((it) => itemRow(it, "active")) : [div().p(12).text_size(12).text_color(t.dim).child("Nothing needs you")]),
      shelf("working", "Working", sec.working.length, () => sec.working.map((it) => itemRow(it, "working")), 0),
      shelf("snoozed", "Snoozed", sec.snoozed.length, () => sec.snoozed.map((it) => itemRow(it, "snoozed")), 0),
      shelf("settled", "Settled", sec.settled.total, () => sec.settled.rows.map((it) => itemRow(it, "settled")), sec.settled.more),
    ].filter(Boolean);
    rowKey = null;
    return v_flex().id("needs-root").size_full().bg(t.chrome).text_color(t.foreground).track_focus(this.focus).tab_index(0).on_key_down((e, c) => this.key(e, c))
      .child(h_flex().h(34).px(10).items_center().gap(6)
        .child(div().flex_1().text_size(12.5).font_semibold().child("Needs you"))
        .when(dismissedN > 0 || this.showHidden, (el) => el.child(btn("needs-dismissed-toggle", this.showHidden ? "Hide dismissed" : `Dismissed ${dismissedN}`, "Show or hide the dismissed rows", () => { this.showHidden = !this.showHidden; })))
        .child(div().id("needs-count").text_size(11.5).text_color(t.muted).child(String(sec.active.length))))
      .child(v_flex().id("needs-list").flex_1().min_h(0).overflow_y_scrollbar().px(8).pb(8).gap(2).children(list))
      .when(this.showHidden && dismissedN > 0, (el) => el.child(v_flex().id("needs-hidden-list").px(4).pb(8).gap(1).opacity(0.7).children(v.hidden.map(hiddenRow))));
  }
}
