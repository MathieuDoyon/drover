// Drover Agents & Squads: agent profiles (command + instructions) and squads (leader + members).
// Dialog modes: props.pick (▶ on a task), props.agent / props.squad (editors).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, Popover, Toggle } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, shared, setShared, notify, exec, appHome, home, hc, focused, readTextFile } from "herdr";
import { lessonPaths } from "./lessons.js";
import { AGENTS_KEY, START_IN_KEY, saveAgent, saveSquad, removeFrom, defaultDrover, droverLabel, envProblem, resolveCoordinator } from "./runs.js";
import { bind, isEnabled, whenLoaded, ready as cfgReady } from "./config.js";
import { gated, sidebarButton } from "./ui.js";
import { buildSquadsPage, EMPTY_TEXT } from "./squadspage.js";
import { toChoices as toChoicesOf, allTicked, toggle, lockedAgents, exportView, previewImport, applyImport, settleFacts, soulNames, labelOf } from "./herd-share.js";
import { importView, confirmImport, prewarmImport, sameConfirmedPlan, sameLocalFacts, sameCatalog, sameExactFacts, compare, squadStatus, barView } from "./factory-view.js";
import { parseFactory } from "./factory.js";
import { sameJson } from "./herd-export.js";
import { createFactorySettings, DEFAULT_URL } from "./factory-settings.js";
import { factoryServices, importedCommits, soulDirs, localSoulHashes, envIdsFor, saveExport, readImportFile, exportsDir, load, loadConfig, loadRuns, loadProjects, launch, startFromSquads, droverList, startDefaults, observeEnded, readEnvNames, writeAgentEnv, deleteAgentEnv, envCounts, modSettings } from "./io.js";

const LAST = "drover.agents.last";
const close = () => closeOverlay(props().overlay);
const dialog = (p, wide, tall = wide) => openOverlay({ mod: "drover-agents", kind: "dialog", width: wide ? 680 : 520, ...(tall ? { height: 0.8 } : {}), props: p });

function commit(result, cx, self) {
  if (result.error) { self.error = result.error; return cx.notify(); }
  setShared(AGENTS_KEY, result.config);
  close();
}

const ui = (t) => ({
  label: (text) => div().pt(12).pb(5).text_size(11.5).text_color(t.dim).child(text),
  field: (el) => el.px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground),
  button: (id, text, primary, action) => h_flex().id(id).h(30).px(12).items_center().rounded(7).cursor_pointer()
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5)
    .hover((s) => s.opacity(0.88)).on_click(action).child(text),
  chip: (id, text, on, action) => h_flex().id(id).h(26).px(9).items_center().rounded(6).cursor_pointer().text_size(12)
    .border_1().border_color(on ? t.accent : t.input).text_color(on ? t.foreground : t.muted)
    .on_click(action).child(text),
  frame: (title, ...children) => v_flex().id("dialog").w_full().max_h_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
    .on_key_down((e, cx) => { if (e.key === "escape") { close(); cx.stop_propagation(); } })
    .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(title))
      .child(div().text_size(11).text_color(t.dim).child("Esc")))
    .children(children),
});

// Environment rows. A saved variable is only a name here: its value is never read into the UI ("set" + Replace).
// A row has { key, name: InputState (new rows), nameText, saved, replacing, value: InputState (new or replacing) }.
class AgentEditor {
  constructor() {
    const cfg = loadConfig();
    this.agent = cfg.agents.find((a) => a.id === props().agent) ?? null;
    const resolved = resolveCoordinator(cfg);
    this.coordinator = this.agent?.coordinator === true;
    this.inheritedCoordinator = Boolean(this.agent && !this.coordinator && resolved.fallback && resolved.id === this.agent.id);
    this.fallbackLocked = Boolean(this.agent?.id === "drover" && !cfg.agents.some((a) => a.id !== this.agent.id && a.coordinator === true));
    const a = this.agent ?? { name: "", command: "claude", instructions: "" };
    this.name = InputState.new({ placeholder: "Opus dev", value: a.name });
    this.command = InputState.new({ placeholder: "claude --model claude-opus-5-6", value: a.command });
    this.instructions = TextareaState.new({ placeholder: "Soul / standing instructions, sent before every task", value: a.instructions, rows: 6 });
    this.error = null;
    this.rows = [];
    this.savedNames = [];
    this.envError = null;
    this.keys = 0;
    this.busy = false;
    // Open lessons: the file is looked for once (probeLessons, own spawn). render() only reads these fields.
    this.lessonsPath = this.agent ? lessonPaths(`${home()}/.config/drover-herdr`, { agent: this.agent.id }).agent : null;
    this.hasLessons = false; this.lessonsChecked = !this.lessonsPath;
    this.name.focus();
  }
  // One existence read, independent of load(): a failing env file or lessons read never affects the other.
  async probeLessons() {
    if (!this.lessonsPath) return;
    try { this.hasLessons = (await readTextFile(this.lessonsPath)) != null; } catch { this.hasLessons = false; }
    this.lessonsChecked = true;
  }
  lessonsReady() { return Boolean(this.lessonsPath && this.hasLessons); }
  openLessons() { if (this.lessonsReady()) exec("open", ["-t", this.lessonsPath]); }
  // Called once with a live context: reads the saved variable names (never values).
  async load() {
    if (!this.agent) return;
    // Open soul edits the file a run reads: the data-dir copy when there is one (the lookup runs here, never in render).
    this.soulDir = this.agent.soul ? (await soulDirs([this.agent.soul]))[this.agent.soul] ?? null : null;
    const r = await readEnvNames(this.agent.id);
    if (r.error) { this.envError = r.error; return; }
    this.savedNames = r.names;
    this.rows = r.names.map((n) => ({ key: ++this.keys, nameText: n, saved: true, replacing: false }));
  }
  masked() { const v = InputState.new({ placeholder: "value" }); v.set_masked(true); return v; }
  addRow() {
    const row = { key: ++this.keys, name: InputState.new({ placeholder: "NAME" }), nameText: "", saved: false, replacing: false, value: this.masked() };
    this.rows.push(row);
    return row;
  }
  removeRow(key) { this.rows = this.rows.filter((r) => r.key !== key); }
  replaceRow(key) {
    const row = this.rows.find((r) => r.key === key);
    if (row && row.saved && !row.replacing) { row.replacing = true; row.value = this.masked(); }
  }
  // [{ name, value }] for writeAgentEnv, or null when the env is untouched. Blank new rows are ignored.
  envRows() {
    const rows = this.rows.map((r) => ({ r, name: (r.saved ? r.nameText : r.name.value()).trim(), value: r.value ? r.value.value() : "" }))
      .filter((x) => x.r.saved || x.name || x.value).map((x) => ({ name: x.name, value: x.value }));
    const same = rows.length === this.savedNames.length && rows.every((x, i) => x.name === this.savedNames[i] && !x.value);
    return same ? null : rows;
  }
  // Order: profile check (pure), env write, then the one setShared (no value in it). A failed step saves nothing.
  save(cx) {
    if (this.busy) return;
    const a = this.agent, rows = this.envRows();
    const names = rows?.map((r) => r.name);
    const problem = rows ? envProblem(names) : null;
    if (problem) { this.error = problem; return cx.notify(); }
    const event = rows ? { at: new Date().toISOString(), action: rows.length ? "set" : "clear", names } : undefined;
    const result = saveAgent(loadConfig(), { id: a?.id, name: this.name.value(), command: this.command.value(), instructions: this.instructions.value(), coordinator: this.coordinator, envEvent: event });
    if (result.error) { this.error = result.error; return cx.notify(); }
    if (!rows) return commit(result, cx, this);
    this.busy = true; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      let w;
      try { w = await writeAgentEnv(result.agent.id, rows); }
      catch { w = { error: "Could not save the environment" }; }
      finally { this.busy = false; }
      if (w.error) { this.error = w.error; return cx.notify(); }
      commit(result, cx, this);
    });
  }
  // The agent and its env file go together. A squad using the agent keeps both.
  remove(cx) {
    if (this.busy) return;
    const result = removeFrom(loadConfig(), "agents", this.agent.id);
    if (result.error) { this.error = result.error; return cx.notify(); }
    this.busy = true;
    cx.spawn(async (cx) => {
      let e = null;
      try { e = await deleteAgentEnv(this.agent.id); }
      catch { e = "the helper failed"; }
      finally { this.busy = false; }
      if (e) { this.error = `Could not remove the environment file: ${e}`; return cx.notify(); }
      commit(result, cx, this);
    });
  }
  coordinatorSection(t) {
    const on = this.coordinator || this.inheritedCoordinator;
    return h_flex().id("main-coordinator").min_h(28).mt(8).px(1).gap(8).items_center().cursor_pointer()
      .on_click((_e, cx) => { if (!this.fallbackLocked) this.coordinator = !this.coordinator; cx.notify(); })
      .child(div().text_size(12.5).text_color(t.foreground).child(`${on ? "☑" : "☐"} Main coordinator`))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(this.fallbackLocked
        ? `${this.inheritedCoordinator ? "inherited as" : "also"} the legacy drover fallback; mark another agent to move it`
        : "the agent Projects opens and cards report to"));
  }
  envSection(t, u) {
    const row = (r) => h_flex().id(`env-${r.key}`).gap(6).items_center()
      .child(r.saved ? div().w(130).flex_none().truncate().text_size(12.5).child(r.nameText) : u.field(Input.new(r.name).w(130).flex_none().h(30)))
      .child(r.saved && !r.replacing
        ? h_flex().flex_1().min_w(0).gap(8).items_center()
          .child(div().text_size(12).text_color(t.dim).child("set"))
          .child(u.button(`rep-${r.key}`, "Replace", false, (_e, cx) => { this.replaceRow(r.key); cx.notify(); }))
        : u.field(Input.new(r.value).flex_1().h(30)))
      .child(u.button(`rm-${r.key}`, "✕", false, (_e, cx) => { this.removeRow(r.key); cx.notify(); }));
    return v_flex().gap(6)
      .child(u.label("Environment (variables for this agent only; saved values are never shown again)"))
      .child(this.envError ? div().text_size(12).text_color(t.blocked).child(`Environment file problem: ${this.envError}`) : div())
      .children(this.rows.map(row))
      .child(h_flex().child(u.button("add-env", "+ Variable", false, (_e, cx) => { this.addRow(); cx.notify(); })))
      .children((this.agent?.envLog ?? []).length
        ? [div().pt(6).text_size(11).text_color(t.dim).child("Environment changes (names only)"),
          ...this.agent.envLog.slice().reverse().map((l) => div().text_size(11).text_color(t.dim).child(l))] : []);
  }
  render(cx) {
    const t = theme(), u = ui(t), a = this.agent;
    return u.frame(a ? `Agent ${a.id} · v${a.version}` : "New agent",
      v_flex().id("agent-editor-body").flex_1().min_h(0).overflow_y_scrollbar().gap(2).children([
      u.label("Name"), u.field(Input.new(this.name).h(34)),
      u.label("Command (no shell quoting)"), u.field(Input.new(this.command).h(34)),
      ...(a?.soul ? [u.label("Soul (sent first; edit the file to change it)"),
        h_flex().id("soul").h(34).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.input).bg(t.background).cursor_pointer()
          .hover((s) => s.bg(t.hover)).on_click(() => { if (this.soulDir) exec("open", ["-t", `${this.soulDir}/${a.soul}.md`]); }) // inactive until the lookup has settled: never the mod copy by default
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(`souls/${a.soul}.md + souls/_herd.md`))
          .child(div().flex_none().text_size(11.5).text_color(t.muted).child("Open ↗"))] : []),
      u.label(a?.soul ? "Extra instructions (sent after the soul)" : "Instructions"), u.field(Textarea.new(this.instructions)).py(6),
      this.coordinatorSection(t),
      this.envSection(t, u),
      h_flex().pt(12).gap(8).items_center()
        .child(u.button("open-lessons", "Open lessons", false, () => this.openLessons()).opacity(this.lessonsReady() ? 1 : 0.5))
        .when(!this.lessonsReady(), (e) => e.child(div().id("lessons-note").text_size(12).text_color(t.muted).child(a ? "none yet" : "none yet (save the agent first)"))),
      this.error ? div().pt(10).text_size(12).text_color(t.blocked).child(this.error) : div(),
      ]),
      h_flex().flex_none().pt(18).gap(8)
        .when(Boolean(a), (el) => el.child(u.button("del", "Delete", false, (_e, cx) => this.remove(cx))))
        .child(div().flex_1()).child(u.button("cancel", "Cancel", false, close)).child(u.button("save", "Save", true, (_e, cx) => this.save(cx)))).h_full();
  }
}

class SquadEditor {
  constructor() {
    const cfg = loadConfig();
    this.squad = cfg.squads.find((s) => s.id === props().squad) ?? null;
    const s = this.squad ?? { name: "", leader: cfg.agents[0]?.id, members: [] };
    this.name = InputState.new({ placeholder: "Dev + Reviewer", value: s.name });
    this.leader = s.leader;
    this.roles = new Map(s.members.map((m) => [m.agent, InputState.new({ placeholder: "Role", value: m.role })]));
    this.error = null;
    this.name.focus();
  }
  render(cx) {
    const t = theme(), u = ui(t), s = this.squad, agents = loadConfig().agents;
    const save = (_e, cx) => commit(saveSquad(loadConfig(), {
      id: s?.id, name: this.name.value(), leader: this.leader,
      members: [...this.roles].map(([agent, role]) => ({ agent, role: role.value() })),
    }), cx, this);
    return u.frame(s ? `Squad ${s.id} · v${s.version}` : "New squad",
      v_flex().id("squad-editor-body").flex_1().min_h(0).overflow_y_scrollbar().gap(2).children([
      u.label("Name"), u.field(Input.new(this.name).h(34)),
      u.label("Leader (gets the task, drives the members)"),
      h_flex().gap(6).flex_wrap().children(agents.map((a) => u.chip(`l-${a.id}`, a.name, this.leader === a.id, (_e, cx) => { this.leader = a.id; cx.notify(); }))),
      u.label("Members (click to add or remove)"),
      h_flex().gap(6).flex_wrap().children(agents.map((a) => u.chip(`m-${a.id}`, a.name, this.roles.has(a.id), (_e, cx) => {
        if (this.roles.has(a.id)) this.roles.delete(a.id); else this.roles.set(a.id, InputState.new({ placeholder: "Role" }));
        cx.notify();
      }))),
      v_flex().pt(6).gap(6).children([...this.roles].map(([id, role]) => h_flex().gap(8).items_center()
        .child(div().w(90).truncate().text_size(12).text_color(t.muted).child(agents.find((a) => a.id === id)?.name ?? id))
        .child(u.field(Input.new(role).flex_1().h(30))))),
      this.error ? div().pt(10).text_size(12).text_color(t.blocked).child(this.error) : div(),
      ]),
      h_flex().flex_none().pt(18).gap(8)
        .when(Boolean(s), (el) => el.child(u.button("del", "Delete", false, (_e, cx) => commit(removeFrom(loadConfig(), "squads", s.id), cx, this))))
        .child(div().flex_1()).child(u.button("cancel", "Cancel", false, close)).child(u.button("save", "Save", true, save))).h_full();
  }
}

// Text with its line breaks, in a box that scrolls. Long text is capped at LINES for the screen only.
const CHUNK = 2000;
// Draws CHUNK lines at a time; "Show more" adds the next CHUNK, so every line can be read. shown: lines drawn now; more: click handler.
const textBox = (t, id, text, max, shown, more) => {
  const lines = String(text).split("\n"), n = shown ?? CHUNK;
  return v_flex().id(id).max_h(max).min_h(0).overflow_y_scrollbar().p(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(11.5).text_color(t.foreground)
    .children(lines.slice(0, n).map((l) => div().child(l === "" ? " " : l)))
    .children(lines.length > n ? [div().id(`${id}-more`).py(4).cursor_pointer().text_color(t.accent).on_click(more).child(`Show ${Math.min(CHUNK, lines.length - n)} more lines (${lines.length - n} not shown yet)`)] : []);
};
const tick = (u, id, on, text, action, locked) => u.chip(id, `${on ? "☑" : "☐"} ${text}${locked ? " (in a squad)" : ""}`, on, locked ? () => {} : action);
const btn = (t, u, id, text, primary, enabled, action) => enabled ? u.button(id, text, primary, action) : u.button(id, text, false, () => {}).text_color(t.dim).border_color(t.border);

// Export: pick agents and squads, see the scan and the full text, then copy it or save it under the exports folder. Nothing leaves the machine.
class ExportDialog {
  constructor() {
    this.cfg = loadConfig();
    this.sel = allTicked(this.cfg);
    this.souls = null;
    this.now = Date.now();
    this.status = null;
    this.busy = false;
    this.shown = {};
  }
  async load() { this.souls = await localSoulHashes(soulNames(this.cfg, "")); }
  view() { return this.souls ? exportView(this.cfg, this.sel, { souls: this.souls, now: this.now, app: "", home: home() }) : null; }
  copy(cx) {
    const v = this.view();
    if (!v?.ok) return;
    cx.write_to_clipboard(v.file);
    this.status = { text: "Copied to the clipboard" };
    notify({ title: "Copied the export", body: "", level: "info" });
    cx.notify();
  }
  save(cx) {
    const v = this.view();
    if (!v?.ok || this.busy) return;
    this.busy = true; this.status = null; cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try { r = await saveExport(this.now, v.file); } catch { r = { error: "Could not save the export" }; }
      this.busy = false;
      this.status = r.error ? { error: r.error } : { text: `Saved ${r.path}` };
      cx.notify();
    });
  }
  render(cx) {
    const t = theme(), u = ui(t), cfg = this.cfg, v = this.view();
    const locked = lockedAgents(cfg, this.sel);
    const pick = (kind, id) => (_e, cx) => { this.sel = toggle(cfg, this.sel, kind, id); this.status = null; cx.notify(); };
    return u.frame("Export agents and squads",
      v_flex().id("export-body").flex_1().min_h(0).overflow_y_scrollbar().gap(2)
        .child(u.label("Agents"))
        .child(h_flex().gap(6).flex_wrap().children(cfg.agents.map((a) => { const on = this.sel.agents.has(a.id) || locked.has(a.id); return tick(u, `xa-${a.id}`, on, labelOf(a.name), pick("agent", a.id), locked.has(a.id)); })))
        .child(u.label("Squads (a squad takes its agents with it)"))
        .child(h_flex().gap(6).flex_wrap().children(cfg.squads.map((s) => tick(u, `xs-${s.id}`, this.sel.squads.has(s.id), labelOf(s.name), pick("squad", s.id)))))
        .child(u.label("Scan"))
        .child(!v ? div().text_size(12).text_color(t.dim).child("Checking the souls…")
          : v.ok ? div().text_size(12).text_color(t.muted).child(v.message)
          : v_flex().gap(2).child(div().text_size(12).text_color(t.blocked).child(v.message))
            .children(v.blocked.map((b) => div().text_size(12).text_color(t.blocked).child(`• ${b}`))))
        .children(v?.warnings?.length ? [v_flex().pt(4).gap(1).children(v.warnings.map((w) => div().text_size(11.5).text_color(t.dim).child(`⚠ ${w}`)))] : [])
        .child(div().pt(8).text_size(11.5).text_color(t.dim).child("Review before sharing: the file holds every command and instruction below, in plain text. Environment variables and their names are never exported."))
        .children(v?.ok ? [u.label("What will be copied or saved"), textBox(t, "export-text", v.file, 260, this.shown["export-text"], (_e, cx) => { this.shown["export-text"] = (this.shown["export-text"] ?? CHUNK) + CHUNK; cx.notify(); })] : [])
        .child(this.status ? div().pt(8).text_size(12).text_color(this.status.error ? t.blocked : t.muted).child(this.status.error ?? this.status.text) : div())
        .child(div().pt(6).text_size(11).text_color(t.dim).child(`Saved files go to ${exportsDir()}`)),
      h_flex().flex_none().pt(14).gap(8).items_center()
        .child(div().flex_1())
        .child(u.button("close", "Close", false, close))
        .child(btn(t, u, "copy", "Copy JSON", false, Boolean(v?.ok), (_e, cx) => this.copy(cx)))
        .child(btn(t, u, "save", this.busy ? "Saving…" : "Save to exports folder", true, Boolean(v?.ok) && !this.busy, (_e, cx) => this.save(cx)))).h_full();
  }
}

// Import: paste the text or give a path, preview what would change, choose per row, then apply. Nothing is written before Apply, and
// Apply is bound to the plan that was shown (the pure core compares digests and refuses a stale one: the dialog previews again).
class ImportDialog {
  constructor() {
    this.text = TextareaState.new({ placeholder: "Paste an exported JSON here", value: "", rows: 5 });
    this.path = InputState.new({ placeholder: "or a path to a file on this machine: an absolute path or ~/…" });
    this.ui = {};       // the person's picks per row
    this.shown = {};    // lines drawn per text box
    this.fileText = null;
    this.ctx = null;
    this.view = null;
    this.error = null;
    this.result = null;
    this.busy = false;
    this.text.focus();
  }
  // The facts the core needs. Read again for every preview and every apply.
  async facts(text, choices) {
    const cfg = loadConfig();
    return settleFacts(cfg, text, { localSouls: await localSoulHashes(soulNames(cfg, text)), supported: 1, home: home() }, choices, envIdsFor);
  }
  refresh() { this.view = this.fileText == null ? null : previewImport(loadConfig(), this.fileText, this.ctx, this.ui); }
  preview(cx, keepPicks = false, note = null) {
    if (this.busy) return;
    this.busy = true; this.error = note; this.result = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        const path = this.path.value().trim();
        let text = this.text.value();
        if (path) { const r = await readImportFile(path); if (r.error) { this.error = r.error; this.view = null; return; } text = r.text; }
        if (!text.trim()) { this.error = "Paste a file or give a path first"; this.view = null; return; }
        this.fileText = text;
        if (!keepPicks) { this.ui = {}; this.shown = {}; }
        this.ctx = await this.facts(text, toChoicesOf(this.ui));
        this.refresh();
      } catch { this.error = "Could not read the facts needed for the preview"; this.view = null; }
      finally { this.busy = false; cx.notify(); }
    });
  }
  // A pick can change which ids the plan allocates (a copy), so the facts are settled again before the view is redrawn.
  setPick(key, patch, cx) {
    if (this.busy) return; // the plan Apply confirmed must not change under it
    this.ui[key] = { ...(this.ui[key] ?? {}), ...patch };
    this.busy = true; cx.notify();
    cx.spawn(async (cx) => {
      try { this.ctx = await this.facts(this.fileText, toChoicesOf(this.ui)); this.refresh(); }
      catch { this.error = "Could not read the facts needed for the preview"; this.view = null; }
      finally { this.busy = false; cx.notify(); }
    });
  }
  apply(cx) {
    if (this.busy || !this.view?.canApply) return;
    const confirmed = this.view.plan, text = this.fileText; // what the click confirmed: the rest of the apply uses only these
    this.busy = true; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      let again = false;
      try {
        this.ctx = await this.facts(text, confirmed.choices);
        // Read the config after the last await: the apply itself is synchronous, so nothing can slip in between.
        const r = applyImport(loadConfig(), confirmed, this.ctx);
        if (r.config) { setShared(AGENTS_KEY, r.config); this.result = r.message; this.view = null; this.fileText = null; }
        else { this.error = r.message; again = true; }
      } catch { this.error = "The import failed; nothing was changed"; }
      finally { this.busy = false; }
      if (again) this.preview(cx, true, this.error); else cx.notify();
    });
  }
  more(id) { return [this.shown[id], (_e, cx) => { this.shown[id] = (this.shown[id] ?? CHUNK) + CHUNK; cx.notify(); }]; }
  rowView(t, u, r) {
    const color = r.action === "blocked" ? t.blocked : r.action === "skip" || r.action === "keep" ? t.dim : t.foreground;
    const what = r.kind === "squad" ? `squad ${r.id || "?"}` : `agent ${r.id || "?"}`;
    const head = h_flex().gap(8).items_center().flex_wrap()
      .child(div().flex_none().text_size(11.5).font_semibold().text_color(color).child(r.action === "blocked" ? "BLOCKED" : r.action.toUpperCase()))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(`${what}${r.name ? ` · ${r.name}` : ""}${r.newId ? ` → ${r.newId}` : ""}`));
    const picks = r.options.length ? h_flex().gap(6).flex_wrap().children(r.options.map((o) => u.chip(`${r.key}-${o.action}`, o.label, r.action === o.action, (_e, cx) => this.setPick(r.key, { action: o.action }, cx)))) : div();
    const detail = r.action === "blocked" ? [] : r.kind === "agent"
      ? [div().text_size(11).text_color(t.dim).child("Command"), textBox(t, `${r.key}-cmd`, r.command, 80, ...this.more(`${r.key}-cmd`)),
        ...(r.coordinator ? [div().text_size(11).text_color(t.dim).child("★ Main coordinator")] : []),
        ...(r.soul ? [div().text_size(11).text_color(t.dim).child(`Soul: ${r.soul}`)] : []),
        div().text_size(11).text_color(t.dim).child("Instructions"), textBox(t, `${r.key}-ins`, r.instructions || "(none)", 140, ...this.more(`${r.key}-ins`))]
      : [div().text_size(11.5).text_color(t.muted).child(`Leader ${r.leader} · members ${r.members.map((m) => `${m.agent}${m.role ? ` (${m.role})` : ""}`).join(", ") || "none"}`)];
    return v_flex().id(`row-${r.key}`).gap(5).p(10).rounded(8).border_1().border_color(r.action === "blocked" ? t.blocked : t.border)
      .child(head).child(picks)
      .children(r.blocked.map((b) => div().text_size(12).text_color(t.blocked).child(`✕ ${b}`)))
      .children(r.warnings.map((w) => div().text_size(11.5).text_color(t.dim).child(`⚠ ${w}`)))
      .children(r.acks.map((a) => u.chip(`${r.key}-ack-${a.kind}`, `${a.ticked ? "☑" : "☐"} ${a.text}`, a.ticked, (_e, cx) => this.setPick(r.key, { [a.kind === "env" ? "ackEnv" : "ackSoul"]: !a.ticked }, cx))))
      .children(detail);
  }
  render(cx) {
    const t = theme(), u = ui(t), v = this.view;
    const body = v_flex().id("import-body").flex_1().min_h(0).overflow_y_scrollbar().gap(6)
      .child(div().text_size(11.5).text_color(t.dim).child("An imported agent runs its command on this machine. Read every command below before you apply. Nothing is written until Apply."))
      .child(u.label("Paste")).child(u.field(Textarea.new(this.text)).py(6))
      .child(u.label("Or a file path")).child(u.field(Input.new(this.path).h(34)))
      .child(h_flex().pt(8).child(u.button("preview", this.busy && !v ? "Reading…" : "Preview", false, (_e, cx) => this.preview(cx))))
      .child(this.error ? div().pt(6).text_size(12).text_color(t.blocked).child(this.error) : div())
      .child(this.result ? div().pt(8).text_size(12.5).text_color(t.foreground).child(this.result) : div())
      .children(v && !v.ok ? v.errors.map((e) => div().pt(6).text_size(12).text_color(t.blocked).child(e)) : [])
      .children(v?.ok ? [u.label(`Preview · ${v.rows.length} row${v.rows.length === 1 ? "" : "s"}`), v_flex().gap(8).children(v.rows.map((r) => this.rowView(t, u, r)))] : []);
    return u.frame("Import agents and squads", body,
      h_flex().flex_none().pt(14).gap(8).items_center()
        .child(div().flex_1()).child(u.button("close", "Close", false, close))
        .child(btn(t, u, "apply", this.busy && v ? "Applying…" : "Apply", true, Boolean(v?.canApply) && !this.busy, (_e, cx) => this.apply(cx)))).h_full();
  }
}

// Start dialog. Each choice resolves: what the person clicked, else what was used last (drover.agents.last), else the configured
// default (drover-config). No runner is invented: when neither names an existing agent or squad, the dialog asks. Read on each render,
// so the mod.json layer applies when it finishes loading and a click is never overwritten by it.
class Picker {
  // space: where the Todos sidebar is shown (the focused space when the picker opens); the Drover chosen here is for this launch only.
  constructor() { this.picked = {}; this.space = focused()?.space ?? null; this.menu = false; }
  get runner() { return this.picked.runner ?? startDefaults().runner; }
  set runner(v) { this.picked.runner = v; }
  get worktree() { return this.picked.worktree ?? startDefaults().worktree; }
  set worktree(v) { this.picked.worktree = v; }
  get report() { return this.picked.report ?? startDefaults().report; }
  set report(v) { this.picked.report = v; }
  droverAt(list = droverList()) { const p = this.picked.drover; return list.some((c) => c.address === p) ? p : defaultDrover(list, this.space); }
  // Stays open until launch ends: a closed overlay's tasks get cancelled.
  start(_e, cx, task = load().find((x) => x.id === props().pick)) {
    if (this.busy) return;
    this.busy = true;
    const runner = this.runner, worktree = this.worktree, report = this.report;
    if (!runner) { this.busy = false; this.error = "Choose an agent or squad."; cx.notify(); return; }
    setShared(LAST, { runner, worktree, report });
    const reportTo = report ? this.droverAt() : null;
    cx.notify();
    cx.spawn(async () => {
      const run = await launch(task, runner, { worktree, reportTo, focus: true });
      // launch stays silent when reportTo is set (the CLI gets the error): the picker shows it.
      if (run.error && reportTo) notify({ title: `${task.id} not started`, body: run.error, level: "error" });
      else if (reportTo) {
        const lead = run.terminals[run.terminals.length - 1];
        await hc(["send", reportTo, `STATUS: run ${run.id} started from the picker: task ${task.id}, leader ${lead.address}`]).catch(() => {});
      }
      close();
    });
  }
  render(cx) {
    const t = theme(), u = ui(t), cfg = loadConfig();
    const task = load().find((x) => x.id === props().pick);
    if (!task) return u.frame("Task not found");
    const row = (kind, x, detail) => {
      const on = this.runner?.kind === kind && this.runner.id === x.id;
      return h_flex().id(`${kind}-${x.id}`).min_h(34).px(10).gap(10).items_center().rounded(7).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.popover)
        .on_click((_e, cx) => { this.runner = { kind, id: x.id }; this.error = null; cx.notify(); })
        .child(div().text_size(13).child(x.name)).child(div().flex_1().truncate().text_size(11).text_color(t.dim).child(detail));
    };
    const choices = droverList(), drover = this.droverAt(choices);
    const coordinator = resolveCoordinator(cfg);
    const targetName = choices.find((c) => c.address === drover)?.name ?? coordinator.name;
    const reportChip = (label) => u.chip("report", `${this.report ? "☑" : "☐"} Report to ${label}`, this.report, (_e, cx) => { this.report = !this.report; cx.notify(); });
    // 2+ coordinators on screen: a Combobox-style list (name · space · address) picks the one this launch reports to.
    const reportRow = () => choices.length < 2 ? reportChip(`${targetName} (${drover})`) : h_flex().gap(6).items_center()
      .child(reportChip(targetName))
      .child(Popover.new("pop-drover").anchor("top_left").open(this.menu).on_open_change((v, cx) => { this.menu = v; cx.notify(); })
        .trigger(h_flex().id("trig-drover").h(26).px(9).items_center().rounded(6).cursor_pointer().text_size(12).border_1().border_color(this.menu ? t.accent : t.input)
          .text_color(t.foreground).child(div().max_w(260).truncate().child(`${droverLabel(choices.find((c) => c.address === drover))} ▾`)))
        .content(v_flex().id("menu-drover").w(300).max_h(240).p(4).gap(1).rounded(8).border_1().border_color(t.input).bg(t.popover).mt(4)
          .overflow_y_scrollbar().children(choices.map((c) =>
            h_flex().id(`drover-${c.address}`).h(28).px(8).items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.foreground)
              .when(c.address === drover, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { this.picked.drover = c.address; this.menu = false; cx.notify(); })
              .child(div().flex_1().min_w(0).truncate().child(droverLabel(c)))))));
    const start = (e, cx) => this.start(e, cx, task);
    const names = (s) => [s.leader, ...s.members.map((m) => m.agent)].map((id) => cfg.agents.find((a) => a.id === id)?.name ?? id).join(" + ");
    // The overlay is 75% of the window tall (io.js pick): a definite height, so the list can shrink and scroll.
    return u.frame(`Start ${task.id}`,
      div().flex_none().pt(4).text_size(12).text_color(t.muted).truncate().child(task.title),
      // The lists scroll on their own; the title and the footer below stay in view at a short window height.
      v_flex().id("choices").flex_1().min_h(110).overflow_y_scrollbar()
        .child(u.label("Agent").flex_none()).child(v_flex().flex_none().gap(4).children(cfg.agents.map((a) => row("agent", a, a.command))))
        .child(u.label("Squad").flex_none()).child(v_flex().flex_none().gap(4).children(cfg.squads.map((s) => row("squad", s, names(s))))),
      h_flex().flex_none().pt(14).gap(8).items_center().flex_wrap()
        .child(u.chip("wt", this.worktree ? "☑ Own git worktree + space" : "☐ Own git worktree + space", this.worktree, (_e, cx) => { this.worktree = !this.worktree; cx.notify(); }))
        .child(drover
          ? reportRow()
          : div().h(26).px(9).flex().items_center().text_size(12).text_color(t.dim).child(`☐ Report to ${coordinator.name}: ${coordinator.name} is not running`)),
      h_flex().flex_none().pt(10).gap(8).items_center()
        .child(this.error || !this.runner ? div().text_size(12).text_color(this.error ? t.blocked : t.muted).child(this.error ?? "Choose an agent or squad.") : div())
        .child(div().flex_1()).child(u.button("cancel", "Cancel", false, close)).child(u.button("go", this.busy ? "Starting…" : "Start", true, start))).h_full();
  }
}

// ---- Factory import (F6). The dry run, Compare and the bar. Nothing here starts an agent: the only writes are the one Import click
// (herd-export apply through confirmImport, then the new souls, then the config) and nothing at all for Cancel, Compare and Refresh.
const PLAN_COLOR = { add: "#7fb2ff", overwrite: "#7fb2ff", differs: "#f5b544", skip: "#8e8e98" };
const AMBER = "#f5b544";
const factoryDialog = (p) => openOverlay({ mod: "drover-agents", kind: "dialog", width: 860, height: 620, props: p });
const same = sameJson;
const AUTO_MS = 5 * 60 * 1000;

// The cached catalog as a snapshot, the local facts and the plan. `res` is a fetch result (state fresh|stale|unavailable); none is read when it is given.
// verify: a plan that is stable. The catalog is read, then the facts, then BOTH again; the two reads must be the same content (files included)
// and the two fact reads equal, and your herd unchanged, or there is no plan ({ unstable: true }). The plan is built from the second reads.
async function factoryPlanFor(picks, res, verify = false, yielder) {
  const S = factoryServices;
  const url = S.url();
  if (!url) return { none: true };
  const parsed = S.parse(url);
  if (!parsed.ok) return { url, res: { state: "unavailable", message: parsed.message ?? "The factory address is not valid" } };
  const snapOf = (r) => ({ files: r.files, commit: r.commit, url, fetchedAt: r.fetchedAt, lastTry: r.lastTry, state: r.state, stale: r.state === "stale", error: r.error ?? null });
  const usable = (r) => r && r.state !== "unavailable" && r.files;
  const r1 = res ?? await S.read(parsed);
  if (!usable(r1)) return { url, res: r1 ?? { state: "unavailable", message: "The factory is unavailable" } };
  const cfg = loadConfig();
  const prepare = async (snapshot, ctx) => {
    if (!ctx.error) await prewarmImport(cfg, snapshot, ctx, yielder);
  };
  const ctx1 = await S.facts(cfg, snapOf(r1), { yielder });
  const snapshot1 = snapOf(r1);
  if (!verify || res) {
    await prepare(snapshot1, ctx1);
    return { url, res: r1, snapshot: snapshot1, cfg, ctx: ctx1, view: importView(cfg, snapshot1, ctx1, picks) };
  }
  await prepare(snapshot1, ctx1); // the equality gates below must never become the first synchronous hash of a large file
  const r2 = await S.read(parsed);
  if (!usable(r2)) return { url, res: r2 ?? r1, unstable: true };
  const ctx2 = await S.facts(cfg, snapOf(r2), { yielder });
  if (!sameCatalog(r1, r2) || !sameExactFacts(ctx1, ctx2) || !same(loadConfig(), cfg)) return { url, res: r2, unstable: true };
  const snapshot = snapOf(r2);
  await prepare(snapshot, ctx2);
  return { url, res: r2, snapshot, cfg, ctx: ctx2, view: importView(cfg, snapshot, ctx2, picks) };
}

const CHANGED_BASE = "The factory or your agents changed since the preview.";
const CHANGED = `${CHANGED_BASE} Review the new plan, then click Import again.`;
const retainedMessage = (n) => `Import did not finish. ${n} new soul files were saved; no agents or squads were added. Review the retained files before retrying.`;
const para = (t, text, color) => div().text_size(12).text_color(color ?? t.muted).child(text);

class FactoryImportDialog {
  constructor() { this.phase = "loading"; this.picks = {}; this.view = null; this.error = null; this.result = null; this.busy = false; this.shown = {}; this.problem = null; }
  async load(cx) { await this.reload(null, cx); }
  async reload(note, cx) {
    let r;
    const yielder = typeof cx?.sleep === "function" ? () => cx.sleep(0) : undefined;
    try { r = await factoryPlanFor(this.picks, undefined, false, yielder); } catch { r = { res: { state: "unavailable", message: "Could not read the factory" } }; }
    this.view = r.view ?? null;
    this.res = r.res ?? null;
    this.problem = r.none ? "No factory is set. Set its address in Settings." : r.view ? null : (r.res?.message || "The factory is unavailable");
    this.error = note;
    this.phase = this.view ? "ready" : "error";
  }
  // A pick changes the plan and its token: the plan is made again.
  applyPicks(next, cx) {
    if (this.busy) return;
    this.picks = next;
    this.busy = true; cx.notify();
    cx.spawn(async (cx) => { try { await this.reload(null, cx); } finally { this.busy = false; cx.notify(); } });
  }
  pick(key, val, cx) {
    if (!val) { const { [key]: _x, ...rest } = this.picks; return this.applyPicks(rest, cx); }
    this.applyPicks({ ...this.picks, [key]: val }, cx);
  }
  updateAllAgents(on, cx) {
    const next = { ...this.picks };
    if (on) {
      for (const r of this.view?.rows ?? []) if (r.kind === "agent" && r.state === "differs") next[r.key] = { action: "overwrite" };
    } else {
      for (const k of Object.keys(next)) if (k.startsWith("agent:") && next[k]?.action === "overwrite") delete next[k];
    }
    this.applyPicks(next, cx);
  }
  // The click confirms the plan that was shown. ONE sequence, nothing is ever deleted:
  //   1 GATE FIRST: a stable plan (catalog files and local facts each read twice, equal) that is the confirmed plan (confirmImport token);
  //   2 create-only soul writes (an existing file is never overwritten);
  //   3 a stable plan again; the second GATE: same catalog content, same herd, the confirmed rows, the local facts as before except the souls written,
  //     and every soul written still holding exactly its text;
  //   4 publish in the same synchronous step as that gate (no await between them).
  // Any refusal or exception after a write keeps the files this run created and says so (the exact message); the next preview sees them as your souls.
  confirm(cx) {
    if (this.busy || !this.view?.canImport) return;
    const reviewed = this.view;
    this.busy = true; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      const S = factoryServices;
      let written = [], published = false, refused = false, error = null, note = null;
      try {
        const yielder = typeof cx?.sleep === "function" ? () => cx.sleep(0) : undefined;
        const first = await factoryPlanFor(reviewed.picks, undefined, true, yielder);
        if (!first.view) refused = true;
        else {
          const r = confirmImport(reviewed, first.cfg, first.snapshot, first.ctx);
          if (r.stale) refused = true;
          else if (r.error) error = r.error;
          else {
            if (r.souls.length) {
              const w = await S.writeSouls(r.souls);
              if (w.error) error = w.retained ? retainedMessage(w.retained) : w.error;
              else written = r.souls.filter((x) => w.created.includes(x.name));
            }
            if (!error) {
              const last = await factoryPlanFor(reviewed.picks, undefined, true, yielder);
              const names = written.map((x) => x.name);
              const ok = Boolean(last.view) && same(loadConfig(), first.cfg) && sameCatalog(last.res, first.res)
                && sameConfirmedPlan(reviewed, last.view, names) && sameLocalFacts(first.ctx, last.ctx, names)
                && written.every((x) => last.ctx.localSoulTexts?.[x.name] === x.text);
              if (ok) {
                setShared(AGENTS_KEY, r.config);
                published = true;
                const added = r.applied.filter((x) => x.action !== "overwrite").length;
                const updated = r.applied.filter((x) => x.action === "overwrite").length;
                this.result = updated && added
                  ? `Imported ${added} new item${added === 1 ? "" : "s"} and updated ${updated} from the factory. Nothing was started.`
                  : updated
                    ? `Updated ${updated} item${updated === 1 ? "" : "s"} from the factory. Nothing was started.`
                    : `Imported ${added} new item${added === 1 ? "" : "s"}. Nothing was started.`;
                this.view = null;
                this.phase = "done";
              } else refused = true;
            }
          }
        }
      } catch { error = "The import failed. Review the plan again before retrying."; }
      if (!published && written.length) { refused = true; error = null; note = retainedMessage(written.length); }
      else if (refused) note = CHANGED;
      this.busy = false;
      if (note) await this.reload(note, cx); else if (error) this.error = error;
      cx.notify();
    });
  }
  more(id) { return [this.shown[id], (_e, cx) => { this.shown[id] = (this.shown[id] ?? CHUNK) + CHUNK; cx.notify(); }]; }
  label(t, text) { return div().pt(4).text_size(11).text_color(t.dim).child(text); }
  detail(t, u, r) {
    if (r.state === "blocked") return [div().text_size(12).text_color(t.blocked).child(`✕ ${r.reason}`)];
    const out = [];
    if (r.kind === "agent" && r.effective) {
      const e = r.effective, box = (id, text, max) => textBox(t, `${r.key}-${id}`, text === "" ? "(none)" : text, max, ...this.more(`${r.key}-${id}`));
      if (r.state === "skip") out.push(div().text_size(11.5).text_color(t.dim).child("Identical to yours; a new squad of this plan uses it"));
      if (r.state === "overwrite") {
        out.push(this.label(t, "New command (will replace yours)"), box("cmd", e.command, 80));
        out.push(this.label(t, "Previous command (replaced)"), box("prev-cmd", e.previousCommand, 80));
        out.push(this.label(t, "Your extra instructions (kept)"), box("extra", e.extra, 100));
        out.push(this.label(t, `Soul used${e.soul ? ` (${e.soul}; untrusted text)` : ""}`), box("soul", e.soulText, 120));
        out.push(this.label(t, "Shared rules (_herd)"), box("rules", e.sharedRules, 100));
        if (r.hasEnv) {
          const envLabel = r.envNames?.length ? ` (${r.envNames.join(", ")})` : "";
          out.push(u.chip(`ack-env-${r.key}`, `${r.ackEnv ? "☑" : "☐"} Keep existing environment${envLabel} with the new command`, r.ackEnv,
            (_e, cx) => this.pick(r.key, { ...(this.picks[r.key] ?? { action: "overwrite" }), action: "overwrite", ackEnv: !r.ackEnv }, cx)));
        }
        if (r.pendingAck?.includes("soul") || r.ackSoul) {
          out.push(u.chip(`ack-soul-${r.key}`, `${r.ackSoul ? "☑" : "☐"} Import without soul (only extra instructions apply)`, r.ackSoul,
            (_e, cx) => this.pick(r.key, { ...(this.picks[r.key] ?? { action: "overwrite" }), action: "overwrite", ackSoul: !r.ackSoul }, cx)));
        }
      } else {
        out.push(this.label(t, r.state === "differs" ? "Your command (kept, used)" : "Command used"), box("cmd", e.command, 80));
        out.push(this.label(t, "Your extra instructions"), box("extra", e.extra, 100));
        out.push(this.label(t, `Soul used${e.soul ? ` (${e.soul}; untrusted text)` : ""}`), box("soul", e.soulText, 120));
        out.push(this.label(t, "Shared rules (_herd)"), box("rules", e.sharedRules, 100));
        if (e.incomingCommand !== undefined) {
          out.push(this.label(t, "In the factory: command (not used)"), box("in-cmd", e.incomingCommand, 80));
          out.push(this.label(t, "In the factory: soul text (not used; untrusted text)"), box("in-soul", e.incomingSoulText, 120));
        }
      }
    } else if (r.kind === "agent") {
      out.push(this.label(t, "Launch command"), textBox(t, `${r.key}-cmd`, r.command, 80, ...this.more(`${r.key}-cmd`)));
      if (r.soul) out.push(this.label(t, `Instructions (soul ${r.soul}; untrusted text)`), textBox(t, `${r.key}-ins`, r.instructions || "(none)", 120, ...this.more(`${r.key}-ins`)));
    } else if (r.kind === "squad") {
      out.push(div().text_size(12).text_color(t.muted).child(`Leader ${r.leader} · members ${r.members.map((m) => `${m.agent}${m.role ? ` (${m.role})` : ""}`).join(", ") || "none"}`));
      for (const c of r.clashes ?? []) out.push(this.label(t, `${c.agent} clashes with yours: your command is used`), textBox(t, `${r.key}-${c.agent}-mine`, c.localCommand, 60, ...this.more(`${r.key}-${c.agent}-mine`)), this.label(t, "the factory's command (not used)"), textBox(t, `${r.key}-${c.agent}-theirs`, c.incomingCommand, 60, ...this.more(`${r.key}-${c.agent}-theirs`)));
    } else if (r.kind === "soul") out.push(this.label(t, "Soul text (untrusted text)"), textBox(t, `${r.key}-text`, r.text || "(none)", 120, ...this.more(`${r.key}-text`)));
    for (const w of r.warnings ?? []) out.push(div().text_size(11.5).text_color(t.dim).child(`⚠ ${w}`));
    return out;
  }
  planRow(t, u, r) {
    const color = r.state === "blocked" ? t.blocked : PLAN_COLOR[r.state];
    const picked = this.picks[r.key];
    const compareBtn = u.chip(`compare-${r.key}`, "Compare", false, () => factoryDialog({ factoryCompare: r.key }));
    const control = r.state === "add" ? u.chip(`skip-${r.key}`, "Skip", false, (_e, cx) => this.pick(r.key, { action: "skip" }, cx))
      : r.state === "skip" && picked?.action === "skip" ? u.chip(`unskip-${r.key}`, "Add", false, (_e, cx) => this.pick(r.key, null, cx))
      : r.state === "differs" ? (r.kind === "soul" ? compareBtn : h_flex().gap(6)
        .child(u.chip(`update-${r.key}`, "Update", false, (_e, cx) => this.pick(r.key, { action: "overwrite" }, cx)))
        .child(compareBtn))
      : r.state === "overwrite" ? h_flex().gap(6)
        .child(u.chip(`keep-${r.key}`, "Keep mine", false, (_e, cx) => this.pick(r.key, null, cx)))
        .child(compareBtn)
      : div();
    return h_flex().id(`row-${r.key}`).gap(10).py(8).items_start().border_b_1().border_color(t.border)
      .child(div().flex_none().w(150).text_size(12.5).font_semibold().text_color(color).child(r.stateLabel))
      .child(div().flex_none().w(190).min_w(0).text_size(12.5).child(`${r.kind[0].toUpperCase()}${r.kind.slice(1)} ${r.name || r.id || "?"}`))
      .child(v_flex().flex_1().min_w(0).gap(3).children(this.detail(t, u, r)))
      .child(div().flex_none().child(control));
  }
  identicalRow(t, rows) {
    const n = (k) => rows.filter((r) => r.kind === k).length;
    const parts = [[n("squad"), "squad"], [n("agent"), "agent"], [n("soul"), "soul"]].filter(([c]) => c).map(([c, k]) => `${c} ${k}${c === 1 ? "" : "s"}`);
    return h_flex().id("row-identical").gap(10).py(8).items_start()
      .child(div().flex_none().w(150).text_size(12.5).font_semibold().text_color(PLAN_COLOR.skip).child("Skip"))
      .child(div().flex_none().w(190).text_size(12.5).child(parts.join(", ")))
      .child(div().flex_1().text_size(12).text_color(t.dim).child("Identical to yours"));
  }
  render(cx) {
    const t = theme(), u = ui(t), v = this.view;
    if (this.phase === "loading") return u.frame("Import from factory", div().flex_1().text_size(12).text_color(t.dim).child("Reading the factory…"), h_flex().flex_none().pt(14).child(div().flex_1()).child(u.button("cancel", "Cancel", false, close))).h_full();
    if (this.phase === "done") return u.frame("Import from factory", div().id("import-body").flex_1().text_size(13).child(this.result), h_flex().flex_none().pt(14).child(div().flex_1()).child(u.button("close", "Close", false, close))).h_full();
    if (!v) return u.frame("Import from factory", v_flex().id("import-body").flex_1().gap(6).child(div().text_size(13).text_color(t.blocked).child(this.problem ?? "The factory is unavailable")), h_flex().flex_none().pt(14).child(div().flex_1()).child(u.button("cancel", "Cancel", false, close))).h_full();
    const paras = v.text ? v.text.split("\n\n") : [];
    const badge = this.res?.state === "stale" ? barView({ url: v.url, fetchedAt: this.res.fetchedAt, lastTry: this.res.lastTry, stale: true }, null, {}).staleBadge : null;
    const staleLine = badge ? ` · ${badge}` : "";
    const identical = v.rows.filter((r) => r.state === "skip" && !this.picks[r.key] && !r.inUse);
    const listed = v.rows.filter((r) => !identical.includes(r));
    const differsAgents = v.rows.filter((r) => r.kind === "agent" && r.state === "differs").length;
    const overwriteAgents = v.rows.filter((r) => r.kind === "agent" && r.state === "overwrite").length;
    const bulkRow = differsAgents || overwriteAgents
      ? [h_flex().id("bulk-agent-updates").gap(8).items_center()
          .children(differsAgents ? [u.chip("update-all-agents", `Update all differing agents (${differsAgents})`, false, (_e, cx) => this.updateAllAgents(true, cx))] : [])
          .children(overwriteAgents ? [u.chip("keep-all-agents", "Keep all mine", false, (_e, cx) => this.updateAllAgents(false, cx))] : [])]
      : [];
    const body = v_flex().id("import-body").flex_1().min_h(0).overflow_y_scrollbar().gap(8)
      .child(div().text_size(11.5).text_color(t.dim).child(`${v.source} · dry run, nothing written yet${staleLine}`))
      .children(paras.slice(0, 3).map((p) => para(t, p)))
      .children(bulkRow)
      .child(h_flex().gap(10).pb(4).border_b_1().border_color(t.border).children(["Plan", "Item", "Detail"].map((h, i) => div().flex_none().w(i === 0 ? 150 : i === 1 ? 190 : 120).text_size(11.5).text_color(t.dim).child(h))))
      .children(listed.map((r) => this.planRow(t, u, r)))
      .children(identical.length ? [this.identicalRow(t, identical)] : [])
      .children(v.ok ? [] : v.errors.map((e) => div().text_size(12).text_color(t.blocked).child(e)))
      .child(v_flex().id("import-warning").gap(5).p(10).rounded(8).border_1().border_color(AMBER).children(paras.slice(3, 5).map((p) => para(t, p, t.foreground))))
      .children(paras.slice(5).map((p) => para(t, p)))
      .child(!v.canImport && v.why ? div().id("import-why").text_size(12.5).text_color(AMBER).child(v.why) : div())
      .child(this.error ? div().id("import-note").text_size(12.5).text_color(AMBER).child(this.error) : div());
    return u.frame("Import from factory", body,
      h_flex().flex_none().pt(14).gap(8).items_center()
        .child(div().flex_1()).child(u.button("cancel", "Cancel", false, close))
        .child(btn(t, u, "import", this.busy ? "Importing…" : v.buttonLabel, true, v.canImport && !this.busy, (_e, cx) => this.confirm(cx)))).h_full();
  }
}

// Compare: read-only. Your copy and the factory's, side by side. No field to edit and no write.
class FactoryCompareDialog {
  constructor() { this.phase = "loading"; this.c = null; this.shown = {}; }
  async load(cx) {
    const yielder = typeof cx?.sleep === "function" ? () => cx.sleep(0) : undefined;
    try {
      const r = await factoryPlanFor({}, undefined, false, yielder);
      this.c = r.view ? compare(r.view, props().factoryCompare) : null;
    } catch { this.c = null; }
    this.phase = this.c ? "ready" : "error";
  }
  more(id) { return [this.shown[id], (_e, cx) => { this.shown[id] = (this.shown[id] ?? CHUNK) + CHUNK; cx.notify(); }]; }
  side(t, title, id, d) {
    const field = (name, text, max = 100) => [div().pt(6).text_size(11).text_color(t.dim).child(name), textBox(t, `${id}-${name}`, text === "" || text == null ? "(none)" : String(text), max, ...this.more(`${id}-${name}`))];
    const rows = !d ? [div().pt(6).text_size(12).text_color(t.dim).child("Not in your herd")]
      : this.c.kind === "agent" ? [...field("Name", d.name, 40), ...field("Soul", d.soul, 40), ...field("Command", d.command, 120), ...field("Extra instructions", d.instructions, 120), ...field("Soul text", d.soulText, 220)]
      : this.c.kind === "squad" ? [...field("Name", d.name, 40), ...field("Leader", d.leader, 40), ...field("Members", (d.members ?? []).map((m) => `${m.agent}${m.role ? ` (${m.role})` : ""}`).join("\n"), 120)]
      : field("Soul text", d.soulText, 300);
    return v_flex().id(id).flex_1().min_w(0).gap(2).child(div().text_size(12).font_semibold().child(title)).children(rows);
  }
  render() {
    const t = theme(), u = ui(t);
    const foot = h_flex().flex_none().pt(14).child(div().flex_1()).child(u.button("close", "Close", false, close));
    if (this.phase !== "ready") return u.frame("Compare", div().flex_1().text_size(13).text_color(this.phase === "error" ? t.blocked : t.dim).child(this.phase === "error" ? "Nothing to compare" : "Reading the factory…"), foot).h_full();
    const c = this.c;
    return u.frame(`Compare · ${c.kind} ${c.id}`,
      v_flex().id("compare-body").flex_1().min_h(0).overflow_y_scrollbar().gap(8)
        .child(div().text_size(11.5).text_color(t.dim).child("Read-only. Your copy is kept; nothing here changes it."))
        .child(h_flex().gap(14).items_start().child(this.side(t, "Your copy", "mine", c.local)).child(this.side(t, "In the factory", "theirs", c.incoming))),
      foot).h_full();
  }
}

// The factory bar of the Agents & Squads panel. bar: { loaded, busy, none, res, view, bv, error }; act: { refresh, review, settings }.
function factoryBarView(t, u, bar, act) {
  const box = () => h_flex().id("factory-bar").gap(10).px(10).py(8).items_center().flex_wrap().rounded(8).border_1().border_color(t.border).bg(t.background);
  const settings = u.button("factory-settings", "Change in Settings", false, act.settings);
  if (!bar?.loaded && !bar?.busy) return box().child(div().flex_1().text_size(12).text_color(t.dim).child("Factory")).child(settings);
  if (bar.none) return box().child(div().flex_1().text_size(12.5).text_color(t.muted).child("No factory set")).child(settings);
  const b = bar.bv;
  const refresh = u.button("factory-refresh", bar.busy ? "Refreshing…" : "Refresh", false, bar.busy ? () => {} : act.refresh);
  const review = btn(t, u, "factory-review", "Review import", true, Boolean(b?.canReview) && !bar.busy, act.review);
  const info = [b?.fetched, b?.counts].filter(Boolean).join(" · ");
  return box()
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(h_flex().gap(8).items_center().child(div().text_size(12.5).font_semibold().child("Factory")).child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(b?.source ?? bar.url ?? "")))
      .child(info ? div().text_size(11.5).text_color(t.dim).child(info) : div())
      .child(bar.error || (bar.res?.state === "unavailable" && bar.res?.message) ? div().text_size(11.5).text_color(t.blocked).child(bar.error ?? bar.res.message) : div()))
    .children(b?.staleBadge ? [div().id("factory-stale").px(7).py(2).rounded(6).border_1().border_color(AMBER).text_size(11).text_color(AMBER).child(b.staleBadge)] : [])
    .children(b?.updateLabel ? [div().id("factory-update").px(7).py(2).rounded(6).border_1().border_color(PLAN_COLOR.add).text_size(11).text_color(PLAN_COLOR.add).child(b.updateLabel)] : [])
    .child(settings).child(refresh).child(review);
}

export default class Agents extends View {
  init(_props, cx) {
    bind({ shared, modSettings });
    this.tab = "squads"; // the Squads | Agents switch of the page
    this.barSeq = 0;
    const p = props() ?? {};
    this.dialog = p.pick ? new Picker() : p.agent !== undefined ? new AgentEditor() : p.squad !== undefined ? new SquadEditor() : p.export ? new ExportDialog() : p.import ? new ImportDialog() : p.factoryImport ? new FactoryImportDialog() : p.factoryCompare ? new FactoryCompareDialog() : null;
    if (!this.dialog) {
      // F8 first run: no built-in herd. A profile that never saved one is asked for the factory address; a saved empty or corrupt herd is user data and is not prompted over.
      this.firstRunDismissed = false;
      this.firstRunSeq = 0;
      this.firstRunInput = InputState.new({ placeholder: DEFAULT_URL, value: DEFAULT_URL });
      if (this.firstRunVisible()) this.firstRunInput.focus();
      this.firstRun = createFactorySettings({ parseUrl: (url) => factoryServices.parse(url), refresh: (parsed, opts) => factoryServices.refresh(parsed, opts), saved: "" });
      this.firstRun.setUrl(DEFAULT_URL);
      this.firstRunInput.on("change", (_e, cx) => { this.firstRun.setUrl(this.firstRunInput.value()); this.firstRunSeq++; cx.notify(); });
      this.firstRunInput.on("submit", (_e, cx) => this.firstRunCheck(cx));
    }
    if (this.dialog?.load) cx.spawn(async (cx) => { await this.dialog.load(cx); cx.notify(); });
    if (this.dialog?.probeLessons) cx.spawn(async (cx) => { await this.dialog.probeLessons(); cx.notify(); });
    // The pickers and editors are dialogs other screens open: they are not the Squads screen and are never switched off.
    if (this.dialog) cx.timer?.every?.(30000, () => { observeEnded(); });
    else whenLoaded("drover-agents", cx, (cx) => this.ensureStarted(cx));
    if (this.dialog instanceof Picker) whenLoaded("drover-agents", cx); // the mod.json layer of the defaults; the render repaints
  }

  // The Squads screen only. Idempotent: off starts nothing; on starts the reaper timer once (the screen launches runs).
  ensureStarted(cx) {
    if (this.started || !isEnabled("drover-agents") || !cfgReady("drover-agents")) return;
    this.started = true;
    cx.timer?.every?.(30000, () => { if (isEnabled("drover-agents")) observeEnded(); });
    this.loadBar(cx, false);
  }

  firstRunVisible() { return !this.dialog && !this.firstRunDismissed && !factoryServices.url() && shared(AGENTS_KEY) == null; }

  // Check uses the Settings state machine verbatim. Only a found factory saves the URL and opens the review dialog.
  firstRunAct(cx, action) {
    if (this.firstRunBusy) return;
    this.firstRun.setUrl(this.firstRunInput.value());
    this.firstRunBusy = true;
    const seq = ++this.firstRunSeq;
    const done = action();
    cx.notify();
    cx.spawn(async (acx) => {
      try {
        await done;
        const v = this.firstRun.view();
        if (seq === this.firstRunSeq && !this.firstRunDismissed && v.saveUrl && factoryServices.saveUrl(v.saveUrl)) {
          factoryDialog({ factoryImport: true });
          factoryServices.autoAt = Date.now();
          this.loadBar(acx, false);
        }
      } finally { this.firstRunBusy = false; acx.notify(); }
    });
  }
  firstRunCheck(cx) { this.firstRunAct(cx, () => this.firstRun.check()); }
  firstRunChoose(i, cx) { this.firstRunAct(cx, () => this.firstRun.choose(i)); }
  firstRunCancel(cx) { this.firstRunDismissed = true; this.firstRunSeq++; cx.notify(); }

  firstRunView(t, u) {
    const v = this.firstRun?.view() ?? { status: "idle", label: "Not checked", icon: "○", message: "", candidates: null };
    const busy = this.firstRunBusy || v.status === "loading";
    const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
    const hhmm = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
    const count = v.count ? `${plural(v.count.squads, "squad")} and ${plural(v.count.agents, "agent")}` : "";
    // The compact form of the SettingsFactory result line: one glyph and words for every state, never color alone.
    let status = "", color = t.muted;
    if (v.status === "loading") status = "Checking… nothing is imported.";
    else if (v.status === "fresh") { status = `Found ${count}${v.checkedAt ? ` · checked ${hhmm(v.checkedAt)}` : ""}`; color = t.accent; }
    else if (v.status === "empty") status = "Nothing found: the folder has no squads or agents. Check the folder in the link.";
    else if (v.status === "stale") { status = `${v.label}: ${count}${v.checkedAt ? ` · last fetched ${hhmm(v.checkedAt)}` : ""}. ${v.message}`; color = t.blocked; }
    else if (v.status === "ambiguous") { status = "That link can mean more than one branch and folder. Choose the one you mean; nothing is guessed."; color = t.blocked; }
    else if (v.status === "error" || v.status === "unavailable") { status = `${v.label}. ${v.message}`; color = t.blocked; }
    const result = status ? h_flex().id("fr-status").gap(7).items_start().text_size(12).child(div().text_color(color).child(v.icon)).child(div().flex_1().text_color(color).child(status)) : div();
    return v_flex().id("first-run-factory").gap(8).p(14).rounded(10).border_1().border_color(t.accent).bg(t.background)
      .child(div().text_size(14).font_semibold().child("Set up your squad factory"))
      .child(div().text_size(12.5).text_color(t.muted).child("Drover ships no built-in agents or squads. Paste a factory link, or keep the suggested one. When a factory is found, the address is saved and a review dry run opens. Nothing is imported or started unless you review the plan and click Import."))
      .child(u.field(Input.new(this.firstRunInput).id("fr-url").h(34)))
      .child(v.fields ? div().text_size(11.5).text_color(t.dim).child(`${v.fields.host} · ${v.fields.repo} · ${v.fields.branch} · ${v.fields.folder}`) : div())
      .child(result)
      .children(v.candidates ? v.candidates.map((c, i) => u.button(`fr-choose-${i}`, `${c.repo} · ${c.branch ?? "default branch"} · /${c.folder}`, false, (_e, cx) => this.firstRunChoose(i, cx))) : [])
      .child(h_flex().pt(4).gap(8).justify_end()
        .child(u.button("fr-cancel", "Not now", false, (_e, cx) => this.firstRunCancel(cx)))
        .child(u.button("fr-check", busy ? "Checking…" : "Check and review", true, busy ? () => {} : (_e, cx) => this.firstRunCheck(cx))));
  }

  // The factory bar. On open: ask the network at most once per 5 minutes, else show the cache. The Refresh button always asks (force).
  // It replaces only the catalog cache: an imported copy is never touched here.
  syncBar(cx) {
    if (!this.started) return;
    const url = factoryServices.url();
    if (this.barUrl !== undefined && url !== this.barUrl) this.loadBar(cx, false, { inRender: true });
  }

  loadBar(cx, force, { inRender = false } = {}) {
    const S = factoryServices;
    const url = S.url();
    const urlChanged = this.barUrl !== undefined && this.barUrl !== url;
    if (this.bar?.busy && !urlChanged) return;
    const seq = ++this.barSeq;
    this.barUrl = url;
    if (!url) {
      this.bar = { loaded: true, none: true, url: "" };
      if (!inRender) cx.notify();
      return;
    }
    const parsed = S.parse(url);
    if (!parsed.ok) {
      this.bar = { loaded: true, url, error: parsed.message ?? "The factory address is not valid" };
      if (!inRender) cx.notify();
      return;
    }
    const ask = force || Date.now() - S.autoAt >= AUTO_MS;
    if (ask && !force) S.autoAt = Date.now();
    const prev = this.bar?.url === url ? this.bar : null;
    this.bar = { ...(prev ?? {}), none: false, busy: true, url };
    if (!inRender) cx.notify();
    cx.spawn(async (cx) => {
      const bar = { loaded: true, busy: false, url };
      try {
        let res = ask ? await S.refresh(parsed, { force }) : await S.read(parsed);
        if (urlChanged && !ask && res?.state === "unavailable" && !res.error) res = await S.refresh(parsed, { force: false });
        if (seq !== this.barSeq || S.url() !== url) return;
        bar.res = res;
        const r = await factoryPlanFor({}, res, false, typeof cx?.sleep === "function" ? () => cx.sleep(0) : undefined);
        if (seq !== this.barSeq || S.url() !== url) return;
        bar.view = r.view ?? null;
        bar.snapshot = r.snapshot ?? null;
        const meta = { url, commit: res.commit, fetchedAt: res.fetchedAt, lastTry: res.lastTry, stale: res.state === "stale", unavailable: !r.view && res.state === "unavailable", error: res.error, branch: res.resolved?.branch, folder: res.resolved?.folder };
        bar.bv = barView(meta, r.view?.counts ?? null, { now: Date.now(), importedCommits: importedCommits(loadConfig()) });
      } catch {
        if (seq !== this.barSeq || S.url() !== url) return;
        bar.error = "The check failed; the last copy is kept";
        bar.bv = barView({ url, unavailable: !prev?.view }, null, { now: Date.now() });
      }
      this.bar = bar;
      cx.notify();
    });
  }

  // Env counts for the list: names only, reloaded when an agent profile changes (every env save bumps its version).
  counts(cfg, cx) {
    const sig = cfg.agents.map((a) => `${a.id}:${a.version}`).join(",");
    if (sig !== this.countsSig && !this.countsBusy) {
      this.countsBusy = true;
      cx.spawn(async (cx) => {
        const c = await envCounts(cfg.agents.map((a) => a.id));
        this.envCount = c; this.countsSig = sig; this.countsBusy = false;
        cx.notify();
      });
    }
    return this.envCount ?? {};
  }

  render(cx) {
    if (this.dialog) return this.dialog.render(cx);
    this.ensureStarted(cx);
    { const g = gated("drover-agents"); if (g) return g; }
    this.syncBar(cx);
    const t = theme(), u = ui(t), cfg = loadConfig();
    const envs = this.counts(cfg, cx);
    // ▶ starts the agent or squad with no task, in a new tab of this space (Drover, a free helper),
    // in the "Opens in" project's repo, else the space's folder. A project on another machine is not offered (its paths are there).
    const projects = loadProjects().filter((p) => !p.remote);
    const startIn = projects.some((p) => p.id === shared(START_IN_KEY)) ? shared(START_IN_KEY) : null; // a removed project: the space
    const startNow = (kind, id) => (_e, cx) => {
      cx.stop_propagation();
      this.starting = id; cx.notify();
      cx.spawn(async (cx) => { await startFromSquads(kind, id, startIn); this.starting = null; cx.notify(); });
    };
    const pickIn = (pid) => (_e, cx) => { setShared(START_IN_KEY, pid); cx.notify(); };
    const opensIn = h_flex().flex_wrap().gap(6).items_center()
      .child(div().text_size(12).text_color(t.muted).child("Project"))
      .child(u.chip("in-space", "Space folder", !startIn, pickIn(null)))
      .children(projects.map((p) => u.chip(`in-${p.id}`, p.name, startIn === p.id, pickIn(p.id))));
    const pg = buildSquadsPage(cfg, { tab: this.tab, envs });
    // F6's factory columns on FP4's table: a Status cell per squad, only once a catalog is loaded.
    const fx = this.bar?.snapshot ? squadStatus(cfg, parseFactory(this.bar.snapshot.files)) : [];
    const status = Object.fromEntries(fx.map((r) => [r.id, r.status])), source = Object.fromEntries(fx.map((r) => [r.id, r.source]));
    if (pg.tab === "squads") for (const r of fx) if (r.status === "New in factory") pg.rows.push({ id: r.id, name: r.name, leader: r.leader, members: r.members, detail: "", version: "", factoryOnly: true });
    if (pg.tab === "squads" && pg.rows.length) pg.empty = null;
    const statusCell = (id) => cell(COLS.c, div().id(`status-${id}`).truncate().text_size(11.5).text_color(status[id] === "Same" ? t.dim : status[id] === "Yours only" ? t.muted : AMBER)).child(status[id] ?? "");
    // The artboard's columns: Squad | Leader | Members, then the team names (not on the artboard) and the row's ▶ Start at a fixed width.
    const COLS = pg.tab === "squads" ? { name: "22%", a: "16%", b: "8%", c: "12%", d: "9%" } : { name: "26%", a: "58%", b: "0%" };
    const cell = (w, el) => el.w(w).flex_none().min_w(0).px(12);
    const headCell = (w, text) => cell(w, div().text_size(12).text_color(t.muted).font_medium()).child(text);
    const START = 150;
    const start = (r) => div().id(`go-${pg.tab === "squads" ? "s" : "a"}-${r.id}`).flex_none().px(7).h(24).flex().items_center().rounded(6).text_size(11.5).text_color(t.muted)
      .hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click(startNow(pg.tab === "squads" ? "squad" : "agent", r.id)).child(this.starting === r.id ? "Starting…" : "▶ Start");
    const openSquad = (s) => () => dialog({ squad: s.id }, false, true), openAgent = (a) => () => dialog({ agent: a.id }, false, true); // a definite height: the editor body scrolls
    const open = pg.tab === "squads" ? openSquad : openAgent;
    const row = (r, i) => h_flex().id(`${pg.tab === "squads" ? "s" : "a"}-${r.id}`).h(44).items_center().text_size(13).cursor_pointer()
      .when(i < pg.rows.length - 1, (el) => el.border_b_1().border_color(t.border)).hover((s) => s.bg(t.hover)).on_click(r.factoryOnly ? () => {} : open(r))
      .child(h_flex().flex_1().min_w(0).items_center()
        .child(cell(COLS.name, div().truncate().font_medium()).child(r.name))
        .when(pg.tab === "squads", (el) => el
          .child(cell(COLS.a, div().truncate()).child(r.leader))
          .child(cell(COLS.b, div().text_color(t.muted)).child(String(r.members)))
          .child(statusCell(r.id))
          .child(cell(COLS.d, div().truncate().text_size(12).text_color(t.muted)).child(source[r.id] ?? "Yours"))
          .child(cell(0, div().truncate().text_size(12).text_color(t.dim)).child(r.detail).flex_1()))
        .when(pg.tab === "agents", (el) => el.child(cell(COLS.a, div().truncate().text_size(12).text_color(t.muted)).child(r.detail))))
      .child(h_flex().w(START).flex_none().justify_end().gap(8).items_center().px(12)
        .child(div().text_size(10.5).text_color(t.dim).child(r.factoryOnly ? "" : `v${r.version}`)).child(r.factoryOnly ? div() : start(r)));
    const tab = (x) => Toggle.new(`tab-${x.id}`).accessibility_label(x.text).pressed(x.on).h(28).px(14).flex().items_center().rounded(6).cursor_pointer().text_size(13)
      .bg(x.on ? t.hover : t.raised).text_color(x.on ? t.foreground : t.muted).on_change((_v, cx) => { this.tab = x.id; cx.notify(); }).child(x.text);
    return v_flex().id("root").size_full().bg(t.surface).text_color(t.foreground)
      .child(h_flex().h(60).flex_none().px(24).gap(12).items_center().border_b_1().border_color(t.border)
        .child(div().text_size(18).font_semibold().child("Squads"))
        .child(h_flex().id("show-tabs").p(3).rounded(9).bg(t.raised).border_1().border_color(t.input).children(pg.tabs.map(tab)))
        .child(div().flex_1())
        .child(u.button("add-new", pg.newLabel, true, pg.tab === "squads" ? () => dialog({ squad: null }, false, true) : () => dialog({ agent: null }, false, true)).h(32).px(12).rounded(8).text_size(13).font_semibold())
        .child(sidebarButton(t, "mods/drover-agents/icons/clipboard-list.svg")))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().px(24).py(16).gap(14)
        .when(this.firstRunVisible(), (el) => el.child(this.firstRunView(t, u)))
        .child(factoryBarView(t, u, this.bar, { refresh: (_e, bcx) => this.loadBar(bcx ?? cx, true), review: () => factoryDialog({ factoryImport: true }), settings: () => openOverlay({ mod: "drover-config", kind: "dialog", width: 860, height: 620, props: { tab: "@factory" } }) }))
        // What the old screen offered and the artboard does not draw: where ▶ Start opens, Export and Import.
        .child(h_flex().id("tools").flex_wrap().gap(10).items_center().child(opensIn).child(div().flex_1())
          .child(u.button("export", "Export…", false, () => dialog({ export: true }, true)))
          .child(u.button("import", "Import…", false, () => dialog({ import: true }, true))))
        .child(v_flex().id("table-scroll").w_full().overflow_x_scrollbar()
          .child(v_flex().id("table").w_full().min_w(760)
            .child(h_flex().h(28).items_center().border_b_1().border_color(t.border)
              .child(h_flex().flex_1().min_w(0).items_center()
                .child(headCell(COLS.name, pg.tab === "squads" ? "Squad" : "Agent"))
                .when(pg.tab === "squads", (el) => el.child(headCell(COLS.a, "Leader")).child(headCell(COLS.b, "Members")).child(headCell(COLS.c, "Status")).child(headCell(COLS.d, "Source")).child(headCell(0, "Team").flex_1()))
                .when(pg.tab === "agents", (el) => el.child(headCell(COLS.a, "Command"))))
              .child(div().w(START).flex_none()))
            .children(pg.rows.map(row))
            .when(pg.empty !== null, (el) => el.child(div().id("empty").pt(16).px(12).text_size(12.5).text_color(t.dim).child(EMPTY_TEXT[pg.empty]))))));
  }
}
