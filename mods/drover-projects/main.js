// Drover Projects: a list of projects (name, repos, folders, base branch). Tasks point at one project by id.
// New / Edit opens a dialog overlay of this same mod (props.projectEdit: a project id, or null for a new one).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, Popover } from "gpui-base";
import { theme, setShared, props, closeOverlay, openOverlay, exec, notify, shared, readTextFile, home } from "herdr";
import { PROJECTS_KEY, addProject, updateProject, removeProject } from "./store.js";
import { resolveCoordinator } from "./runs.js";
import { loadPolicy, load, loadProjects, loadConfig, modSettings, remote, setRemoteWrites, projectDroverNow, openProjectDrover, setProjectQueue, projectsPageNow } from "./io.js";
import { projectRows, showRows, headerText, QUEUE_NOTE, SHOW_ACTIVE, SHOW_ALL } from "./projectpage.js";
import { writesToggle } from "./remote-write-ui.js";
import { withRemote, remoteOf } from "./remote.js";
import { bind, isEnabled, whenLoaded, ready as cfgReady, cfg } from "./config.js";
import { gated, pageSwitch, showChip, sidebarButton } from "./ui.js";
import { lessonPaths } from "./lessons.js";

const button = (t, id, text, primary, action) =>
  h_flex().id(id).h(30).px(12).items_center().rounded(7).cursor_pointer()
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5)
    .hover((s) => s.opacity(0.88)).on_click(action).child(text);

export const openEditor = (id) => openOverlay({ mod: "drover-projects", kind: "dialog", modal: true, width: 540, height: 0.8, props: { projectEdit: id ?? null } }); // a definite height (as the proof and pick dialogs): the body scrolls inside it

// The first repo path that is not a git repo, or null. A missing folder fails git too.
export async function badRepo(paths) {
  for (const path of paths) {
    const r = await exec("git", ["rev-parse", "--git-dir"], { cwd: path }).catch(() => null);
    if (!r || r.code !== 0) return path;
  }
  return null;
}

export class ProjectEditor {
  constructor(cx) {
    const p = props().projectEdit ? loadProjects().find((x) => x.id === props().projectEdit) : null;
    this.project = p ?? null;
    this.error = null;
    this.closed = false;
    this.saving = false;
    this.name = InputState.new({ placeholder: "Name, e.g. Acme", value: p?.name ?? "" });
    this.repos = TextareaState.new({ placeholder: "/path/to/repo (one per line, first is the default)", value: (p?.repos ?? []).map((r) => r.path).join("\n"), rows: 3 });
    this.folders = TextareaState.new({ placeholder: "/path/to/folder (one per line)", value: (p?.folders ?? []).join("\n"), rows: 3 });
    this.branch = InputState.new({ placeholder: "main", value: p?.branch ?? "main" });
    // Remote binding (an existing project only): the project's cards then live on another machine, read-only here.
    const r = p ? remoteOf(loadProjects(), p.id) : null;
    this.machine = InputState.new({ placeholder: "machine name", value: r?.machine ?? "" });
    this.remoteId = InputState.new({ placeholder: "P-… (the project's id on that machine)", value: r?.projectId ?? "" });
    this.remoteMsg = null; this.binding = false; this.bindGen = 0;
    this.org = InputState.new({ placeholder: "acme (optional)", value: p?.org ?? "" });
    this.squad = p?.release_squad ?? ""; // the release squad: an id picked from this machine's squads, "" = none (no free text)
    this.squadMenu = false;
    // Open lessons: the file is looked for once, here. render() only reads these fields. A file that appears later shows after the dialog is reopened.
    this.savedOrg = p?.org ?? "";
    const paths = lessonPaths(`${home()}/.config/drover-herdr`, { org: this.savedOrg, project: p?.id });
    this.lessonsPath = paths.org?.lessons ?? null;
    this.hasLessons = false; this.lessonsChecked = !this.lessonsPath;
    this.projectLessonsPath = paths.project; // null for a new project: it has no id yet
    this.hasProjectLessons = false; this.projectLessonsChecked = !this.projectLessonsPath;
    const probe = (path, found, checked) => cx.spawn(async (acx) => {
      let has = false;
      try { has = (await readTextFile(path)) != null; } catch { has = false; }
      this[found] = has; this[checked] = true;
      if (!this.closed) acx.notify();
    });
    if (this.lessonsPath) probe(this.lessonsPath, "hasLessons", "lessonsChecked");
    if (this.projectLessonsPath) probe(this.projectLessonsPath, "hasProjectLessons", "projectLessonsChecked");
    this.name.focus();
    cx.timer.after(300, () => this.name.focus());
  }

  // The release squad choices: None, then this machine's squads. A saved squad that is no longer local stays listed as "<id> (missing)" so a save keeps it.
  squadOptions() {
    const squads = loadConfig().squads;
    const opts = [{ id: "", label: "None (no release hand-off)" }, ...squads.map((q) => ({ id: q.id, label: q.name && q.name !== q.id ? `${q.name} (${q.id})` : q.id }))];
    if (this.squad && !squads.some((q) => q.id === this.squad)) opts.push({ id: this.squad, label: `${this.squad} (missing)`, missing: true });
    return opts;
  }
  pickSquad(id, cx) {
    if (!this.squadOptions().some((o) => o.id === id)) return; // only an option can be picked
    this.squad = id; this.squadMenu = false; cx?.notify();
  }
  setSquadMenu(open, cx) { this.squadMenu = open; cx.notify(); }

  // Checks the repo paths, then saves. One save at a time; an error leaves the dialog open and saves nothing.
  async save(cx) {
    if (this.closed || this.saving) return;
    this.saving = true;
    const f = { name: this.name.value(), repos: this.repos.value(), folders: this.folders.value(), branch: this.branch.value(), org: this.org.value(), release_squad: this.squad };
    await loadPolicy("drover-config").catch(() => {}); // the mod.json layer of queue_default
    const apply = () => (this.project ? updateProject(loadProjects(), this.project.id, f) : addProject(loadProjects(), f, Date.now(), cfg("drover-config", "queue_default") === true));
    const r = apply();
    const bad = r.error || remoteOf(loadProjects(), this.project?.id) ? null : await badRepo(r.project.repos.map((x) => x.path)); // a remote project's paths are on the other machine
    // Recompute from the list as it is now: another dialog may have saved during the git checks.
    const fresh = bad ? r : apply();
    this.saving = false;
    if (fresh.error || bad) { this.error = fresh.error ?? `${bad} does not exist or is not a git repo`; cx.notify(); return; }
    setShared(PROJECTS_KEY, fresh.projects);
    this.close();
  }

  // Check the machine and its project (a read), then save the binding. Refusals show their message and save nothing.
  async bindRemote(cx) {
    if (this.closed || this.binding || !this.project) return;
    const gen = ++this.bindGen, expected = JSON.stringify(remoteOf(loadProjects(), this.project.id) ?? null);
    this.binding = true; this.remoteMsg = "Checking…"; cx.notify();
    const r = await remote.bind(this.project, { machine: this.machine.value().trim(), projectId: this.remoteId.value().trim() }, { tasks: load(), projects: loadProjects() });
    this.binding = false;
    // An Unbind, a close or another dialog's change while checking cancels this attempt: it never writes back.
    if (gen !== this.bindGen || JSON.stringify(remoteOf(loadProjects(), this.project.id) ?? null) !== expected) { this.remoteMsg = "Cancelled: the binding changed while checking"; cx.notify(); return; }
    if (r.error) { this.remoteMsg = r.error; cx.notify(); return; }
    const now = loadProjects(); // another dialog may have saved meanwhile
    if (!now.some((x) => x.id === this.project.id) || load().some((x) => x.project === this.project.id && !x.archived)) { this.remoteMsg = "The project changed while checking: try again"; cx.notify(); return; }
    setShared(PROJECTS_KEY, withRemote(now, this.project.id, r.project.remote));
    this.remoteMsg = `Bound to ${r.project.remote.machine}: its cards now show on the Board and Tasks`;
    cx.notify();
  }

  // The writes switch: remote.writes off refuses every write to that machine at once (nothing is queued).
  toggleWrites(cx) {
    const cur = remoteOf(loadProjects(), this.project?.id);
    if (!cur) return;
    setRemoteWrites(this.project.id, cur.writes === false);
    cx.notify();
  }

  unbindRemote(cx) {
    const cur = remoteOf(loadProjects(), this.project?.id);
    this.bindGen++;
    if (!cur) return;
    remote.detach(cur.machine, cur.projectId);
    setShared(PROJECTS_KEY, withRemote(loadProjects(), this.project.id, null));
    this.remoteMsg = "Unbound: this project shows its local cards again";
    cx.notify();
  }

  // Enabled only for the saved org, with the file there when the dialog opened. Opening reads and writes nothing.
  lessonsReady() { return Boolean(this.lessonsPath && this.hasLessons && this.org.value().trim() === this.savedOrg); }

  openLessons() {
    if (this.lessonsReady()) exec("open", ["-t", this.lessonsPath]);
  }

  // Enabled only for a saved project, with the file there when the dialog opened.
  projectLessonsReady() { return Boolean(this.projectLessonsPath && this.hasProjectLessons); }

  openProjectLessons() {
    if (this.projectLessonsReady()) exec("open", ["-t", this.projectLessonsPath]);
  }

  close() {
    if (this.closed) return;
    this.closed = true; this.bindGen++;
    closeOverlay(props().overlay);
  }

  render(_cx) {
    const t = theme();
    const label = (text) => div().pt(12).pb(5).text_size(11.5).text_color(t.dim).child(text);
    const field = (el) => el.px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground);
    return v_flex().id("project-editor").w_full().max_h_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(h_flex().items_center()
        .child(h_flex().flex_1().items_center().gap(6).text_size(15).font_semibold()
          .child(this.project ? "Edit project" : "New project")
          .when(Boolean(this.project), (el) => el.child(h_flex().id("copy-project-id").px(6).py(2).gap(6).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => {
              cx.write_to_clipboard(this.project.id);
              this.copied = true; cx.notify();
              cx.timer.after(1500, (cx) => { this.copied = false; cx.notify(); });
            })
            .child(this.project.id)
            .child(div().text_size(11).font_weight(400).text_color(this.copied ? t.done : t.dim).child(this.copied ? "Copied" : "⧉ Copy")))))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(v_flex().id("project-editor-body").flex_1().min_h(0).overflow_y_scrollbar() // the body scrolls; the header (Esc) and the Cancel/Save row stay in view
      .child(label("Name")).child(field(Input.new(this.name).h(34)))
      .child(label("Repos (git, one path per line, first is the default)")).child(field(Textarea.new(this.repos)).py(6))
      .child(label("Folders (one path per line)")).child(field(Textarea.new(this.folders)).py(6))
      .child(label("Base branch")).child(field(Input.new(this.branch).h(34)))
      .child(label("Org (optional: shared lessons)")).child(field(Input.new(this.org).h(34)))
      .child(label("Release squad (optional: runs the release hand-off after a merge)"))
      .child(Popover.new("pop-release-squad").anchor("top_left").open(this.squadMenu).on_open_change((v, cx) => this.setSquadMenu(v, cx))
        .trigger(h_flex().id("release-squad").h(34).px(10).gap(8).items_center().rounded(7).border_1().border_color(t.input).bg(t.raised).cursor_pointer().text_size(12.5).text_color(t.foreground)
          .hover((st) => st.opacity(0.88))
          .child(div().flex_1().min_w(0).truncate().child(this.squadOptions().find((o) => o.id === this.squad)?.label ?? "None (no release hand-off)"))
          .child(div().text_color(t.dim).child("▾")))
        .content(!this.squadMenu ? div() : v_flex().id("squad-menu").w(320).max_h(260).mt(4).p(4).rounded(10).bg(t.popover).border_1().border_color(t.input).text_size(12.5).text_color(t.foreground)
          .children(this.squadOptions().map((o) => h_flex().id(`squad-opt-${o.id || "none"}`).h(32).px(10).gap(8).items_center().rounded(6).cursor_pointer()
            .hover((st) => st.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation?.(); this.pickSquad(o.id, cx); })
            .child(div().flex_1().min_w(0).truncate().text_color(o.missing ? t.muted : t.foreground).child(o.label))
            .child(div().w(12).text_color(t.accent).child(o.id === this.squad ? "✓" : ""))))))
      .when(this.squadOptions().some((o) => o.missing), (e) => e.child(div().id("squad-missing-note").pt(4).text_size(12).text_color(t.muted).child("This squad is not one of this machine's squads: it is kept until you pick another.")))
      .child(h_flex().pt(8).gap(8).items_center()
        .child(button(t, "open-lessons", "Org lessons", false, () => this.openLessons()).opacity(this.lessonsReady() ? 1 : 0.5))
        .when(!this.lessonsReady(), (e) => e.child(div().id("lessons-note").text_size(12).text_color(t.muted).child(this.org.value().trim() && this.org.value().trim() !== this.savedOrg ? "none yet (save the org first)" : "none yet"))))
      .child(h_flex().pt(8).gap(8).items_center()
        .child(button(t, "open-project-lessons", "Project lessons", false, () => this.openProjectLessons()).opacity(this.projectLessonsReady() ? 1 : 0.5))
        .when(!this.projectLessonsReady(), (e) => e.child(div().id("project-lessons-note").text_size(12).text_color(t.muted).child(this.project ? "none yet" : "none yet (save the project first)"))))
      .when(Boolean(this.project), (el) => el
        .child(label("Remote: machine (hc machine ls) and the project's id there. Its cards show here; with writes on you can change them from here."))
        .child(h_flex().gap(8).child(field(Input.new(this.machine).h(34).w(160))).child(field(Input.new(this.remoteId).h(34).flex_1())))
        .child(h_flex().pt(8).gap(8).items_center()
          .child(button(t, "bind-remote", remoteOf(loadProjects(), this.project.id) ? "Rebind" : "Bind", false, (_e, cx) => cx.spawn((acx) => this.bindRemote(acx))))
          .when(Boolean(remoteOf(loadProjects(), this.project.id)), (e) => e.child(button(t, "unbind-remote", "Unbind", false, (_e, cx) => this.unbindRemote(cx))))
          .when(Boolean(this.remoteMsg), (e) => e.child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child(this.remoteMsg))))
        .when(Boolean(remoteOf(loadProjects(), this.project.id)), (e) => {
          const g = writesToggle(remoteOf(loadProjects(), this.project.id));
          return e.child(h_flex().pt(8).gap(8).items_center()
            .child(button(t, "toggle-writes", g.on ? "Turn writes off" : "Turn writes on", false, (_e, cx) => this.toggleWrites(cx)))
            .child(div().id("writes-note").flex_1().min_w(0).text_size(12).text_color(t.muted).child(`${g.label}: ${g.note}`)));
        })))
      .when(Boolean(this.error), (el) => el.child(div().pt(10).text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().pt(18).gap(8).child(div().flex_1())
        .child(button(t, "ed-cancel", "Cancel", false, () => this.close()))
        .child(button(t, "ed-save", "Save", true, (_e, cx) => cx.spawn((acx) => this.save(acx))))).h_full(); // h_full on the root, as the drover-agents dialogs: a definite height for the flex_1 body
  }
}

export default class Projects extends View {
  init(_props, cx) {
    if (props()?.overlay && "projectEdit" in props()) { this.editor = new ProjectEditor(cx); return; }
    bind({ shared, modSettings });
    whenLoaded("drover-projects", cx);
    this.confirm = null; // id of the project whose ✕ was clicked once
    this.show = SHOW_ACTIVE; this.queueBusy = new Set(); // the Show chip; project ids with a queue switch in flight
    // The Drover button state of every project: read here, on a timer, never in render (render only reads this cache).
    this.drover = new Map(); this.sig = "";
    this.refreshDrover();
    cx.timer.every(1000, (cx) => { if (isEnabled("drover-projects") && this.refreshDrover()) cx.notify(); });
  }

  // true when something changed (the screen then repaints).
  refreshDrover() {
    const next = new Map(loadProjects().map((p) => [p.id, projectDroverNow(p)]));
    const sig = JSON.stringify([...next]);
    if (sig === this.sig) return false;
    this.sig = sig; this.drover = next;
    return true;
  }

  openDrover(id, cx) {
    cx.spawn(async (cx) => {
      const done = openProjectDrover(id); // errors are notified by the open itself; a failed open leaves no dot
      this.refreshDrover(); cx.notify(); // Opening… at once
      try { await done; } finally { this.refreshDrover(); cx.notify(); }
    });
  }

  // The queue switch: the same path as `drover queue on|off` (setProjectQueue). The screen repaints at once, so the header count follows the click.
  setQueue(id, on, cx) {
    if (this.queueBusy.has(id)) return; // one switch at a time per project
    this.queueBusy.add(id);
    cx.spawn(async (acx) => {
      try {
        const r = await setProjectQueue(id, on);
        if (r.error) notify({ title: "Queue not changed", body: r.error, level: "error" });
        else if (r.noWake) notify({ title: "Queue on", body: r.told ? "The project's Drover has no Queue wakeup: told it to create one." : "The project's Drover has no Queue wakeup: tell it \"queue is on\".", level: "info" });
      } finally { this.queueBusy.delete(id); acx.notify(); }
    });
    cx.notify();
  }

  render(cx) {
    if (this.editor) return this.editor.render(cx);
    const t = theme();
    { const g = gated("drover-projects"); if (g) return g; }
    const projects = loadProjects(), now = projectsPageNow();
    const all = projectRows({ projects, tasks: now.tasks, runs: now.runs, live: now.live, alive: now.alive, squads: loadConfig().squads, home: home() });
    const rows = showRows(all, this.show, Date.now()), hidden = all.length - rows.length;
    const remove = (p) => (cx) => {
      if (this.confirm !== p.id) { this.confirm = p.id; cx.timer.after(4000, (cx) => { if (this.confirm === p.id) { this.confirm = null; cx.notify(); } }); return; }
      this.confirm = null;
      const r = removeProject(projects, load(), p.id);
      if (r.error) notify({ title: `${p.name} not removed`, body: r.error, level: "error" });
      else setShared(PROJECTS_KEY, r.projects);
    };
    const link = (id, text, action, color = t.muted) => div().id(id).px(6).h(22).flex().items_center().rounded(5).text_size(11.5).text_color(color)
      .cursor_pointer().hover((s) => s.bg(t.raised)).on_click((_e, cx) => { action(cx); cx.notify(); }).child(text);
    const dot = (k) => (k === "live" ? t.working ?? t.done : k === "idle" ? t.idle : t.dim);
    // The artboard's columns: percentages of the table area (20/24/9/12/17/9/9), then the actions of the row (not on the artboard) at a fixed width.
    const W = { name: "20%", repo: "24%", branch: "9%", queue: "12%", squad: "17%", open: "9%", active: "9%" };
    const cell = (w, el) => el.w(w).flex_none().min_w(0).px(12);
    const mono = (text, w) => cell(w, div().truncate().text_size(12).text_color(t.muted).font_family("JetBrains Mono")).child(text);
    const toggle = (r) => h_flex().gap(8).items_center()
      .child(pageSwitch(t, `queue-${r.id}`, r.queue, (on, ecx) => this.setQueue(r.id, on, ecx), { label: `Queue ${r.name}`, disabled: this.queueBusy.has(r.id) }))
      .child(div().id(`queue-label-${r.id}`).text_size(12).text_color(r.queue ? t.foreground : t.muted).child(r.queue ? "On" : "Off"));
    const headCell = (w, text) => cell(w, div().text_size(12).text_color(t.muted).font_medium()).child(text);
    const ACTIONS = 250;
    const row = (r, i) => {
      const p = projects.find((x) => x.id === r.id);
      const d = this.drover.get(r.id) ?? { state: "none", dot: "none", label: `Open ${resolveCoordinator(loadConfig()).name}`, disabled: false };
      return h_flex().id(`p-${r.id}`).h(48).items_center().text_size(13).when(i < rows.length - 1, (el) => el.border_b_1().border_color(t.border)).hover((s) => s.bg(t.hover))
        .child(h_flex().flex_1().min_w(0).items_center()
          .child(cell(W.name, h_flex().gap(8).items_center()).child(div().id(`dot-${r.id}`).w(8).h(8).flex_none().rounded_full().bg(dot(d.dot))).child(div().truncate().font_medium().child(r.name)))
          .child(mono(r.repo, W.repo)).child(mono(r.branch, W.branch))
          .child(cell(W.queue, div()).child(toggle(r)))
          .child(cell(W.squad, div().truncate().text_color(t.muted)).child(r.squad))
          .child(cell(W.open, div()).child(String(r.open)))
          .child(cell(W.active, div()).child(String(r.active))))
        .child(h_flex().w(ACTIONS).flex_none().justify_end().gap(6).items_center().px(12)
          .child(h_flex().id(`drover-${r.id}`).h(24).px(10).items_center().rounded(6).text_size(11.5).border_1().border_color(t.input)
            .bg(d.state === "live" ? t.raised : t.solid).text_color(d.state === "live" ? t.foreground : t.solid_foreground)
            .opacity(d.disabled ? 0.55 : 1)
            .when(!d.disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => this.openDrover(r.id, cx)))
            .when(d.disabled && Boolean(d.reason), (el) => el.on_click((_e, cx) => { notify({ title: "Drover not opened", body: d.reason, level: "error" }); cx.notify(); }))
            .child(d.label))
          .child(link(`e-${r.id}`, "Edit", () => openEditor(r.id)))
          .child(link(`x-${r.id}`, this.confirm === r.id ? "Remove project?" : "✕", remove(p), this.confirm === r.id ? t.blocked : t.muted)));
    };
    return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground)
      .child(h_flex().h(60).flex_none().px(24).gap(12).items_center().border_b_1().border_color(t.border)
        .child(div().text_size(18).font_semibold().child("Projects"))
        .child(div().id("header-count").text_size(12).text_color(t.muted).child(headerText(projects)))
        .child(div().flex_1())
        .child(showChip(t, this.show === SHOW_ACTIVE ? "Show: active ×" : "Show: all", () => { this.show = this.show === SHOW_ACTIVE ? SHOW_ALL : SHOW_ACTIVE; }))
        .child(button(t, "new", "+ New project", true, () => openEditor(null)).h(32).px(12).rounded(8).text_size(13).font_semibold())
        .child(sidebarButton(t, "mods/drover-projects/icons/clipboard-list.svg")))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().px(24).py(16)
        // The table scrolls sideways when the page is narrower than its columns: the header, the rows and the row actions move together.
        .child(v_flex().id("table-scroll").w_full().overflow_x_scrollbar()
          .child(v_flex().id("table").w_full().min_w(980)
            .child(h_flex().h(28).items_center().border_b_1().border_color(t.border)
              .child(h_flex().flex_1().min_w(0).items_center()
                .child(headCell(W.name, "Project")).child(headCell(W.repo, "Default repo")).child(headCell(W.branch, "Branch")).child(headCell(W.queue, "Queue"))
                .child(headCell(W.squad, "Release squad")).child(headCell(W.open, "Open cards")).child(headCell(W.active, "Active runs")))
              .child(div().w(ACTIONS).flex_none()))
            .children(rows.map(row))))
        .when(all.length === 0, (el) => el.child(div().id("empty").pt(16).text_size(12.5).text_color(t.dim).child("No projects yet. Press + New project.")))
        .when(all.length > 0 && rows.length === 0, (el) => el.child(div().id("empty").pt(16).text_size(12.5).text_color(t.dim).child(`No active projects (${hidden} hidden). Click the Show chip to see all.`)))
        .when(all.length > 0 && hidden > 0 && rows.length > 0, (el) => el.child(div().id("hidden-note").pt(12).text_size(12).text_color(t.dim).child(`${hidden} project${hidden === 1 ? "" : "s"} hidden by the Show filter.`)))
        .child(div().id("queue-note").pt(16).text_size(12).text_color(t.muted).child(QUEUE_NOTE)));
  }
}
