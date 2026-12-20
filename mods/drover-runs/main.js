// Drover Runs: every agent/squad run with its members' live status.
// A stopped agent is "stopped: check the result", never "done": only the person or `drover move` says review.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, theme, setShared, shared } from "herdr";
import { RUNS_KEY, stopTargets, openCommand } from "./runs.js";
import { STRIP_MAX } from "./runsview.js";
import { EMPTY_TEXT, nextShow } from "./runspage.js";
import { createRunsCache } from "./runscache.js";
import { loadRuns, edit, observeEnded, modSettings, resumeSquad, cancelResume, recoverResume, runsWorld } from "./io.js";
import { bind, isEnabled, whenLoaded, ready as cfgReady } from "./config.js";
import { gated, showChip, sidebarButton } from "./ui.js";

export default class Runs extends View {
  init(_props, cx) {
    this.confirm = null;
    this.show = "today"; // the Show chip: today (active + ended today) | active | all
    this.showEnded = true; // ended rows are drawn in the table, so their resume state is read
    this.resumeBusy = null;
    this.open = new Set(); // runs whose members and actions are expanded
    this.hover = null; // the table row under the pointer: its actions show
    this.copied = null; // the run whose worktree path was just copied
    this.stripAll = false; // false: the strip stops at STRIP_MAX cards ("+N more")
    this.query = "";
    this.search = InputState.new({ placeholder: "Search ended runs" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); this.refreshNow(); cx.notify(); });
    bind({ shared, modSettings });
    this.started = false;
    this.stopped = false; // seen off since the last tick that was on
    // Everything render draws is derived HERE (init, a 1 s tick, after the screen's own saves), never in render: render reads this.cache.get() only.
    this.cache = createRunsCache({ read: () => runsWorld({ resume: this.showEnded }), opts: () => ({ show: this.show, showEnded: this.showEnded, query: this.query, stripAll: this.stripAll }) });
    this.cache.refresh();
    // The 1 s tick: starts the screen when it is on (idempotent: also the off -> on transition, which observes again) and refreshes the cache; a repaint only when it changed.
    cx.timer.every(1000, (cx) => { this.ensureStarted(cx); if (this.started && isEnabled("drover-runs") && this.cache.refresh()) cx.notify(); });
    whenLoaded("drover-runs", cx, (cx) => this.ensureStarted(cx));
  }

  forget(id) { setShared(RUNS_KEY, loadRuns().filter((x) => x && x.id !== id)); }

  // After the screen's own save or toggle: derive again now, so the next render shows it without waiting for the tick.
  refreshNow() { this.cache.refresh(); }

  // Resume squad on an ended run: one click = one resumeSquad call (the flag is set before the first await). A failure is notified by resumeSquad itself.
  startResume(id, cx) {
    if (this.resumeBusy) return;
    this.resumeBusy = id;
    cx.spawn(async (cx) => { try { await resumeSquad(id, { focus: true }); } finally { this.resumeBusy = null; this.refreshNow(); cx.notify(); } });
    cx.notify();
  }

  // Recover / Cancel of a crashed attempt. One click = one call; nothing recovers by itself.
  startRecover(id, adopt, cx) {
    if (this.resumeBusy) return;
    this.resumeBusy = id;
    cx.spawn(async (cx) => { try { await recoverResume(id, { adopt }); } finally { this.resumeBusy = null; this.refreshNow(); cx.notify(); } });
    cx.notify();
  }

  // Idempotent. Off: no observeEnded (it can kill parked workers) and no timer. On: starts once; back from off, observes again.
  ensureStarted(cx) {
    if (!isEnabled("drover-runs")) { this.stopped = this.started; return; }
    if (!cfgReady("drover-runs")) return;
    if (this.started) { if (this.stopped) { this.stopped = false; observeEnded(); } return; }
    this.started = true;
    observeEnded();
    this.cache.refresh();
    cx.timer.every(60000, (cx) => { if (!isEnabled("drover-runs")) return; observeEnded(); cx.notify(); }); // ages; saves first-observed end times
  }

  render(cx) {
    const t = theme();
    { const g = gated("drover-runs"); if (g) return g; }
    const v = this.cache.get(); // memory only: no exec, read, write, timer or spawn below this line
    const m = v.model; // derived by the cache (runsview.js): the order, the strip, the table, the chips
    const color = { blocked: t.blocked, working: t.working, stopped: t.done, ended: t.dim, gone: t.dim, running: t.idle, idle: t.idle, done: t.done };
    const link = (id, text, action, fg = t.muted) => div().id(id).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(fg)
      .cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => { action(cx); this.refreshNow(); cx.notify(); }).child(text);
    const toggle = (set, id) => { if (set.has(id)) set.delete(id); else set.add(id); };

    const stopLink = (e) => link(`stop-${e.r.id}`, this.confirm === e.r.id ? "Click again to kill all" : "Stop", () => {
      if (this.confirm !== e.r.id) { this.confirm = e.r.id; return; }
      this.confirm = null;
      for (const a of stopTargets(e.r, v.alive)) run("terminal.kill", { terminal: a });
    });
    // The worktree path is never drawn: only this action copies it.
    const copyLink = (e) => (e.copyPath ? link(`copy-${e.r.id}`, this.copied === e.r.id ? "Copied" : "Copy path", (cx) => { cx.write_to_clipboard(e.copyPath); this.copied = e.r.id; }) : null);
    // flex_wrap: on a narrow card the buttons move to a second line, Stop is never cut off.
    const actions = (e) => h_flex().id(`actions-${e.r.id}`).flex_wrap().gap(2).items_center()
      .when(Boolean(e.r.space), (el) => el.child(link(`room-${e.r.id}`, "Open room", () => run("space.select", { id: e.r.space }))))
      .when(Boolean(e.task), (el) => el.child(link(`task-${e.r.id}`, "Task", () => edit(e.r.task))))
      .when(Boolean(e.copyPath), (el) => el.child(copyLink(e)))
      .when(e.status !== "ended", (el) => el.child(stopLink(e)));
    const tags = (e) => [e.flags.deleted ? "task deleted" : null, e.flags.noLeader ? "no leader" : null, e.flags.machine ? `remote · ${e.flags.machine}` : null].filter(Boolean)
      .map((x) => div().px(5).rounded(4).bg(t.raised).text_size(10.5).text_color(t.muted).flex_none().child(x));
    const members = (e) => v_flex().gap(1).children(e.rows.map((mm) => h_flex().id(`m-${e.r.id}-${mm.address}`).min_h(26).px(6).pl(6 + mm.depth * 14).gap(8).items_center().rounded(6)
      .when(mm.dim, (el) => el.opacity(0.5))
      .when(mm.focusable, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click(() => run(openCommand(mm), { terminal: mm.address })))
      .child(div().w(6).h(6).rounded(3).flex_none().bg(color[mm.status] ?? t.idle))
      .child(div().text_size(12).flex_none().child(mm.name))
      .child(div().flex_1().truncate().text_size(11).text_color(t.dim).child([mm.role, mm.address].filter(Boolean).join(" · ")))
      .child(div().text_size(11).flex_none().text_color(color[mm.status] ?? t.muted).child(mm.status))
      .child(div().w(44).flex_none().text_size(11).text_color(t.dim).child(mm.durationText))));
    // Expanded detail: the live line, the members (click one to focus its terminal), the branch, the actions.
    // onCard: the detail sits under a strip card, which already shows the live line and its own action row.
    const detail = (e, { onCard = false } = {}) => v_flex().gap(4).pl(14).pb(6)
      .when(!onCard && Boolean(e.line), (el) => el.child(div().truncate().text_size(11).text_color(e.line.stale ? t.dim : t.muted).when(e.line.stale, (d) => d.opacity(0.5)).child(e.lineText)))
      .child(members(e))
      .child(div().text_size(10.5).text_color(t.dim).truncate().child([e.r.id, `started ${e.startedText} ago`, e.task ? `column ${e.task.column}` : null, e.r.worktree?.branch].filter(Boolean).join(" · ")))
      .when(!onCard, (el) => el.child(actions(e)));
    const expand = (e) => (_ev, cx) => { toggle(this.open, e.r.id); this.copied = null; cx.notify(); };

    // ---- Needs you: a card for each run that needs the person; it keeps only Open room (the other actions are in the run's row)
    const pg = v.page;
    const card = (c) => v_flex().id(`run-${c.id}`).w(420).flex_none().p(12).px(14).gap(6).rounded(10).bg(t.raised).border_1().border_color(t.blocked)
      .child(div().truncate().text_size(11).text_color(t.dim).font_family("JetBrains Mono").child(c.head))
      .child(div().id(`title-${c.id}`).truncate().text_size(13).font_medium().child(c.title))
      .child(h_flex().gap(8).items_center().text_size(12).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child(c.sub))
        .when(Boolean(c.space), (el) => el.child(div().id(`card-room-${c.id}`).px(10).py(4).flex_none().rounded(6).border_1().border_color(t.input).text_color(t.foreground).font_medium()
          .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => run("space.select", { id: c.space })).child("Open room"))));
    const strip = v_flex().id("strip").px(24).pt(16).gap(10)
      .child(h_flex().gap(10).items_center()
        .child(div().text_size(12).font_semibold().text_color(t.blocked).child(`NEEDS YOU · ${pg.strip.count}`))
        .when(pg.strip.more > 0, (el) => el.child(link("strip-more", `+${pg.strip.more} more`, () => { this.stripAll = true; this.refreshNow(); }, t.foreground)))
        .when(this.stripAll && pg.strip.count > STRIP_MAX, (el) => el.child(link("strip-less", "Show fewer", () => { this.stripAll = false; this.refreshNow(); }))))
      .child(h_flex().gap(12).flex_wrap().children(pg.strip.cards.map(card)));

    // ---- the table: every run (the Needs you ones too), one line each; hover or click shows the actions and the members
    // The artboard's columns as percentages of the table area (13/30/15/10/20/12), then the ended-run actions at a fixed width; the table scrolls sideways below its minimum.
    const W = { id: "13%", task: "30%", squad: "15%", state: "10%", line: "20%", started: "12%", end: 230 };
    const cell = (w, el) => el.w(w).flex_none().min_w(0).px(12);
    const tone = { working: t.working, asks: t.blocked, stopped: t.done, waiting: t.dim, ended: t.muted };
    // Ended runs: Resume squad / Cancel resume / Recover, then Forget. The same controls as before, now in the run's action bar.
    const endedActions = (e) => {
      const { r, status, resume } = e;
      return [
        ...(status === "ended" && (this.resumeBusy === r.id || resume?.state === "live") ? [link(`resume-cancel-${r.id}`, "Cancel resume", () => cancelResume(r.id))] : []),
        ...(status === "ended" && this.resumeBusy !== r.id && resume?.state === "needs-recovery" ? [
          div().h(22).px(7).flex().items_center().text_size(11.5).text_color(t.blocked).child("Resume needs recovery"),
          div().id(`resume-recover-${r.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(t.foreground).cursor_pointer().hover((x) => x.bg(t.raised))
            .on_click((_e, cx) => this.startRecover(r.id, true, cx)).child("Recover"),
          div().id(`resume-abandon-${r.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(t.muted).cursor_pointer().hover((x) => x.bg(t.raised))
            .on_click((_e, cx) => this.startRecover(r.id, false, cx)).child("Cancel")] : []),
        ...(status === "ended" && this.resumeBusy !== r.id && resume?.state === "none" && resume.can ? [div().id(`resume-${r.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(t.muted)
          .cursor_pointer().hover((x) => x.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => this.startResume(r.id, cx)).child("Resume squad")] : []),
        link(`forget-${r.id}`, "Forget", () => this.forget(r.id)),
      ];
    };
    const tableRow = (row) => {
      const e = row.e, open = this.open.has(e.r.id), hot = open || this.hover === e.r.id, ended = e.status === "ended";
      // The hover sits on the container (row + action bar): the pointer moving down to the bar stays inside it.
      return v_flex().id(`run-${e.r.id}`).on_hover((on, cx) => { if (on) this.hover = e.r.id; else if (this.hover === e.r.id) this.hover = null; cx.notify(); })
        .child(h_flex().id(`row-${e.r.id}`).h(40).items_center().text_size(13).border_b_1().border_color(t.border).cursor_pointer().hover((x) => x.bg(t.hover)).on_click(expand(e))
          .child(h_flex().flex_1().min_w(0).items_center()
            .child(cell(W.id, div().truncate().text_size(12).text_color(t.muted).font_family("JetBrains Mono")).child(String(row.id ?? "")))
            .child(cell(W.task, h_flex().gap(6).items_center()).child(div().truncate().child(String(row.task ?? ""))).children(tags(e)))
            .child(cell(W.squad, div().truncate()).child(String(row.squad ?? "—")))
            .child(cell(W.state, div().truncate().text_color(tone[row.tone] ?? t.muted)).child(ended ? String(row.state ?? "ended") : `● ${row.state ?? ""}`))
            .child(cell(W.line, div().truncate().text_color(t.muted).when(Boolean(e.line?.stale), (d) => d.opacity(0.5))).child(String(row.line ?? "")))
            .child(cell(W.started, div().truncate().text_color(t.muted)).child(String(row.started ?? "—"))))
          // An ended run keeps its Resume squad / Recover / Forget in the row, always drawn (a hidden Resume would not be found). A live run leaves the cell empty.
          .child(h_flex().w(W.end).flex_none().gap(2).items_center().justify_end().px(8).children(ended ? endedActions(e) : [])))
        .when(hot && !open && !ended, (el) => el.child(h_flex().pl(12).pb(4).child(actions(e))))
        .when(open, (el) => el.child(detail(e)));
    };
    const head = (w, text) => cell(w, div().text_size(12).text_color(t.muted).font_medium()).child(text);

    return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground)
      .child(h_flex().h(60).flex_none().px(24).gap(12).items_center().border_b_1().border_color(t.border)
        .child(div().text_size(18).font_semibold().child("Runs"))
        .child(div().id("header-count").text_size(12).text_color(t.muted).child(pg.header))
        .children(m.chips.map((c, i) => div().id(`slots-${i}`).h(22).px(8).flex().items_center().rounded(11).border_1().border_color(t.border).text_size(11).text_color(t.muted).child(c.text)))
        .child(div().flex_1())
        .child(showChip(t, pg.chip, () => { this.show = nextShow(this.show); this.showEnded = this.show !== "active"; this.refreshNow(); }))
        .child(Input.new(this.search).w(220).h(32).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13))
        .child(sidebarButton(t, "mods/drover-runs/icons/clipboard-list.svg")))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar()
        .when(pg.strip.count > 0, (el) => el.child(strip))
        .when(pg.rows.length > 0, (el) => el.child(v_flex().id("table-wrap").px(24).pt(20).pb(20)
          // The table scrolls sideways when the page is narrower than its columns: the header, the rows and the ended-run actions move together.
          .child(v_flex().id("table-scroll").w_full().overflow_x_scrollbar()
            .child(v_flex().id("table").w_full().min_w(1100)
              .child(h_flex().h(28).items_center().border_b_1().border_color(t.border)
                .child(h_flex().flex_1().min_w(0).items_center()
                  .child(head(W.id, "Run")).child(head(W.task, "Task")).child(head(W.squad, "Squad")).child(head(W.state, "State")).child(head(W.line, "Line")).child(head(W.started, "Started")))
                .child(div().w(W.end).flex_none()))
              .children(pg.rows.map(tableRow))))
          .when(pg.endedMore > 0, (x) => x.child(div().id("ended-more").pt(10).text_size(12).text_color(t.dim).child(`${pg.endedMore} older ended runs not shown: search to narrow.`)))))
        .when(pg.empty !== null, (el) => el.child(div().id("empty").p(24).text_size(12.5).text_color(t.dim).child(EMPTY_TEXT[pg.empty]))));
  }
}
