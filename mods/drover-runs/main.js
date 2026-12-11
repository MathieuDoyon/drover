// Drover Runs: every agent/squad run with its members' live status.
// A stopped agent is "stopped: check the result", never "done": only the person or `drover move` says review.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, theme, setShared, shared } from "herdr";
import { RUNS_KEY, stopTargets, openCommand } from "./runs.js";
import { STRIP_MAX } from "./runsview.js";
import { createRunsCache } from "./runscache.js";
import { loadRuns, edit, observeEnded, modSettings, resumeSquad, cancelResume, recoverResume, runsWorld } from "./io.js";
import { bind, isEnabled, whenLoaded, ready as cfgReady } from "./config.js";
import { gated } from "./ui.js";

export default class Runs extends View {
  init(_props, cx) {
    this.confirm = null;
    this.showEnded = false;
    this.resumeBusy = null;
    this.open = new Set(); // runs whose members and actions are expanded
    this.hover = null; // the table row under the pointer: its actions show
    this.copied = null; // the run whose worktree path was just copied
    this.stripAll = false; // false: the strip stops at STRIP_MAX cards ("+N more")
    this.query = "";
    this.search = InputState.new({ placeholder: "Search ended runs: title, id, task" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); this.refreshNow(); cx.notify(); });
    bind({ shared, modSettings });
    this.started = false;
    this.stopped = false; // seen off since the last tick that was on
    // Everything render draws is derived HERE (init, a 1 s tick, after the screen's own saves), never in render: render reads this.cache.get() only.
    this.cache = createRunsCache({ read: () => runsWorld({ resume: this.showEnded }), opts: () => ({ showEnded: this.showEnded, query: this.query, stripAll: this.stripAll }) });
    this.cache.refresh();
    // The 1 s tick: starts the screen when it is on (idempotent: also the off -> on transition, which observes again) and refreshes the cache; a repaint only when it changed.
    cx.timer.every(1000, (cx) => { this.ensureStarted(cx); if (this.started && isEnabled("drover-runs") && this.cache.refresh()) cx.notify(); });
    whenLoaded("drover-runs", cx, (cx) => this.ensureStarted(cx));
  }

  forget(id) { setShared(RUNS_KEY, loadRuns().filter((x) => x.id !== id)); }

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
    const hue = (e) => (e.waiting && !e.attention ? t.dim : color[e.status]);

    const stopLink = (e) => link(`stop-${e.r.id}`, this.confirm === e.r.id ? "Click again to kill all" : "Stop", () => {
      if (this.confirm !== e.r.id) { this.confirm = e.r.id; return; }
      this.confirm = null;
      for (const a of stopTargets(e.r, v.alive)) run("terminal.kill", { terminal: a });
    });
    // The worktree path is never drawn: only this action copies it.
    const copyLink = (e) => (e.copyPath ? link(`copy-${e.r.id}`, this.copied === e.r.id ? "Copied" : "Copy path", (cx) => { cx.write_to_clipboard(e.copyPath); this.copied = e.r.id; }) : null);
    const actions = (e) => h_flex().gap(2).items_center()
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
    const detail = (e, withLine = true) => v_flex().gap(4).pl(14).pb(6)
      .when(withLine && Boolean(e.line), (el) => el.child(div().truncate().text_size(11).text_color(e.line.stale ? t.dim : t.muted).when(e.line.stale, (d) => d.opacity(0.5)).child(e.lineText)))
      .child(members(e))
      .child(div().text_size(10.5).text_color(t.dim).truncate().child([e.r.id, `started ${e.startedText} ago`, e.task ? `column ${e.task.column}` : null, e.r.worktree?.branch].filter(Boolean).join(" · ")))
      .child(actions(e));
    const expand = (e) => (_ev, cx) => { toggle(this.open, e.r.id); this.copied = null; cx.notify(); };
    const dot = (c, n = 8) => div().w(n).h(n).rounded(n / 2).flex_none().bg(c);
    const focusButton = (e) => (e.focus
      ? div().id(`focus-${e.r.id}`).h(22).px(8).flex().items_center().rounded(5).text_size(11.5).bg(t.raised).border_1().border_color(t.border).text_color(t.foreground).cursor_pointer()
        .hover((x) => x.bg(t.hover)).on_click(() => run(e.focus.command, { terminal: e.focus.address })).child(`Focus ${e.focus.name}`)
      : null);

    // ---- the attention strip: a card for each run that needs the person
    const card = (e) => v_flex().id(`run-${e.r.id}`).flex_1().min_w(0).p(8).gap(4).rounded(8).bg(t.background).border_1().border_color(color[e.status])
      .child(h_flex().gap(6).items_center().child(dot(color[e.status])).child(div().flex_1().truncate().text_size(11.5).font_semibold().text_color(color[e.status]).child(e.badge))
        .child(div().text_size(11).text_color(t.dim).truncate().child(e.projectName ?? "")).child(div().text_size(11).text_color(t.dim).child(e.startedText)))
      .child(div().id(`title-${e.r.id}`).truncate().text_size(12.5).font_semibold().cursor_pointer().on_click(expand(e)).child(e.title))
      .when(Boolean(e.line), (el) => el.child(div().truncate().text_size(11).text_color(e.line.stale ? t.dim : t.muted).when(e.line.stale, (d) => d.opacity(0.5)).child(e.lineText)))
      .when(tags(e).length > 0, (el) => el.child(h_flex().gap(4).children(tags(e))))
      .child(h_flex().gap(2).items_center().when(Boolean(e.focus), (el) => el.child(focusButton(e))).child(actions(e)))
      .when(this.open.has(e.r.id), (el) => el.child(detail(e, false)));
    const chunks = []; for (let i = 0; i < m.strip.length; i += 3) chunks.push(m.strip.slice(i, i + 3));
    const strip = v_flex().id("strip").p(8).gap(6).border_b_1().border_color(t.border)
      .child(h_flex().gap(8).items_center().px(2)
        .child(div().text_size(12).font_semibold().child("Needs you"))
        .child(div().px(5).rounded(4).bg(t.raised).text_size(10.5).text_color(t.blocked).child(String(m.strip.length + m.more)))
        .child(div().flex_1().text_size(11).text_color(t.dim).truncate().child("Blocked on a dialog, or stopped with a result to check"))
        .when(m.more > 0, (el) => el.child(link("strip-more", `+${m.more} more`, () => { this.stripAll = true; }, t.foreground)))
        .when(this.stripAll && m.strip.length > STRIP_MAX, (el) => el.child(link("strip-less", "Show fewer", () => { this.stripAll = false; }))))
      .children(chunks.map((row, i) => h_flex().id(`strip-row-${i}`).gap(8).children([...row.map(card), ...Array.from({ length: 3 - row.length }, () => div().flex_1())])));

    // ---- the table: every other run, one line each; hover or click shows the actions and the members
    const tableRow = (e) => {
      const open = this.open.has(e.r.id), hot = open || this.hover === e.r.id;
      // The hover sits on the container (row + action bar): the pointer moving down to the bar stays inside it.
      return v_flex().id(`run-${e.r.id}`).on_hover((on, cx) => { if (on) this.hover = e.r.id; else if (this.hover === e.r.id) this.hover = null; cx.notify(); }).child(h_flex().id(`row-${e.r.id}`).h(30).px(8).gap(8).items_center().rounded(6).cursor_pointer().hover((x) => x.bg(t.hover)).on_click(expand(e))
        .child(dot(hue(e)))
        .child(div().w(104).flex_none().truncate().text_size(10.5).text_color(t.dim).child(e.r.task ?? e.r.id))
        .child(h_flex().flex_1().min_w(0).gap(6).items_center().child(div().truncate().text_size(12.5).child(e.title)).children(tags(e)))
        .child(div().w(110).flex_none().truncate().text_size(11).text_color(t.muted).child(e.projectName ?? ""))
        .child(h_flex().w(70).flex_none().gap(3).items_center().children(e.dots.map((d) => dot(color[d.status] ?? t.idle, 7))))
        .child(div().w(130).flex_none().truncate().text_size(11).text_color(hue(e)).child(e.badge))
        .child(div().w(48).flex_none().text_size(11).text_color(t.dim).child(e.startedText)))
        .when(hot && !open, (el) => el.child(h_flex().pl(120).pb(4).child(actions(e))))
        .when(open, (el) => el.child(detail(e)));
    };

    // ---- ended runs: collapsed behind one button; a search narrows the 141
    const endedRow = (e) => {
      const { r, status, resume } = e;
      return v_flex().id(`run-${r.id}`).child(h_flex().id(`row-${r.id}`).min_h(28).px(8).gap(8).items_center().rounded(6).hover((x) => x.bg(t.hover)).cursor_pointer().on_click(expand(e))
        .child(dot(t.dim, 6))
        .child(div().w(104).flex_none().truncate().text_size(10.5).text_color(t.dim).child(r.id))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(e.title))
        .children(tags(e))
        .child(div().text_size(11).text_color(t.dim).flex_none().child(`started ${e.startedText} ago`))
        .when(status === "ended" && (this.resumeBusy === r.id || resume?.state === "live"), (el) => el.child(link(`resume-cancel-${r.id}`, "Cancel resume", () => cancelResume(r.id))))
        .when(status === "ended" && this.resumeBusy !== r.id && resume?.state === "needs-recovery", (el) => el
          .child(div().h(22).px(7).flex().items_center().text_size(11.5).text_color(t.blocked).child("Resume needs recovery"))
          .child(div().id(`resume-recover-${r.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(t.foreground).cursor_pointer().hover((x) => x.bg(t.raised))
            .on_click((_e, cx) => this.startRecover(r.id, true, cx)).child("Recover"))
          .child(div().id(`resume-abandon-${r.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(t.muted).cursor_pointer().hover((x) => x.bg(t.raised))
            .on_click((_e, cx) => this.startRecover(r.id, false, cx)).child("Cancel")))
        .when(status === "ended" && this.resumeBusy !== r.id && resume?.state === "none" && resume.can, (el) => el.child(div().id(`resume-${r.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).text_color(t.muted)
          .cursor_pointer().hover((x) => x.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => this.startResume(r.id, cx)).child("Resume squad")))
        .child(link(`forget-${r.id}`, "Forget", () => this.forget(r.id))))
        .when(this.open.has(r.id), (el) => el.child(detail(e)));
    };
    const ended = v_flex().id("ended-section").border_t_1().border_color(t.border).p(8).gap(4)
      .child(h_flex().gap(8).items_center()
        .child(link("ended", this.showEnded ? `Hide ended (${m.ended.count})` : `Show ended (${m.ended.count})`, () => { this.showEnded = !this.showEnded; }))
        .when(this.showEnded, (el) => el.child(Input.new(this.search).w(280).h(26).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(11.5))
          .child(div().flex_1().text_size(11).text_color(t.dim).child(m.ended.matches > m.ended.shown.length ? `showing ${m.ended.shown.length} newest of ${m.ended.matches}: search to narrow` : `${m.ended.matches} ended`))))
      .children(m.ended.shown.map(endedRow))
      .when(this.showEnded && m.ended.shown.length === 0, (el) => el.child(div().p(6).text_size(11.5).text_color(t.dim).child(this.query ? "No ended run matches." : "No ended runs.")));

    return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground)
      .child(h_flex().h(36).px(12).gap(8).items_center().border_b_1().border_color(t.border)
        .child(div().flex_1().text_size(13).font_semibold().child("Runs"))
        .children(m.chips.map((c, i) => div().id(`slots-${i}`).h(22).px(8).flex().items_center().rounded(11).border_1().border_color(t.border).text_size(11).text_color(t.muted).child(c.text))))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar()
        .when(m.strip.length > 0, (el) => el.child(strip))
        .when(m.empty !== null && !m.strip.length, (el) => el.child(div().p(14).text_size(12).text_color(t.dim).child(m.empty === "no-active" ? "No active runs." : "No runs yet. Press ▶ on a task.")))
        .when(m.rows.length > 0, (el) => el.child(v_flex().id("table").p(8).gap(1).children(m.rows.map(tableRow))))
        .child(ended));
  }
}
