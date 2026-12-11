// The project dialog's Org field and Open lessons button (#57 L5): saved, cleared, validated; the button opens the org lessons.md and creates nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const { ProjectEditor } = await import("../drover-projects/main.js");
const { NODE } = await import(new URL("./stubs/el.js", import.meta.url).href);
const { until, drain } = await import(new URL("./stubs/until.js", import.meta.url).href);
const findNode = (n, id) => (n.id === id ? n : n.kids.map((k) => findNode(k, id)).find(Boolean));

const repo = mkdtempSync(join(tmpdir(), "org-repo-"));
execFileSync("git", ["init", "-q", repo]);
const HOME = "/home/u";
const PROJECT_LESSONS = (id) => `${HOME}/.config/drover-herdr/projects/${id}/lessons.md`;
const LESSONS = (org) => `${HOME}/.config/drover-herdr/orgs/${org}/lessons.md`;

let host, cx;
// files: paths readTextFile finds. Returns the editor once its one-time existence read has finished.
async function open(projectEdit, { state = {}, files = [] } = {}) {
  host = globalThis.__host = {
    props: { overlay: "ov1", projectEdit }, state, notified: [], closeCalls: [], home: HOME, calls: [], reads: [],
    closeOverlay: (id) => host.closeCalls.push(id),
    readTextFile: async (p) => { host.reads.push(p); return files.includes(p) ? "# lessons\n" : null; },
    writeTextFile: async (...a) => { host.calls.push(["write", ...a]); },
    exec: async (cmd, args, opts) => {
      if (cmd === "open") { host.calls.push([cmd, ...args]); return { code: 0 }; }
      try { execFileSync(cmd, args, { cwd: opts?.cwd, stdio: "ignore" }); return { code: 0 }; } catch { return { code: 1 }; }
    },
  };
  cx = { timer: { after() {} }, notify() { cx.notified++; }, notified: 0, spawn(fn) { return Promise.resolve().then(() => fn(cx)); } };
  const e = new ProjectEditor(cx);
  if (projectEdit) await until(() => e.lessonsChecked === true && e.projectLessonsChecked === true, "the lessons checks finished");
  return e;
}
const projects = () => host.state["drover.projects"] ?? [];
const savedWith = async (org) => {
  const state = {};
  const e = await open(null, { state });
  e.name.set_value("Acme"); e.repos.set_value(repo);
  if (org !== undefined) e.org.set_value(org);
  await e.save(cx);
  return { state, id: state["drover.projects"]?.[0]?.id };
};
const render = (e) => e.render(cx)[NODE];
const rec = (fn) => { globalThis.__rec = { ids: [], texts: [], inputs: [] }; try { return fn(); } finally { globalThis.__rec = undefined; } };
const projectLessons = (e) => rec(() => findNode(render(e), "open-project-lessons"));
const openLessons = (e) => rec(() => findNode(render(e), "open-lessons"));

test("Org field: a slug is saved on a new project; blank saves no org key", async () => {
  const a = await savedWith("acme-1");
  assert.equal(a.state["drover.projects"][0].org, "acme-1");
  const b = await savedWith("  ");
  assert.equal("org" in b.state["drover.projects"][0], false);
});

test("Org field: blank clears an existing org", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state });
  assert.equal(e.org.value(), "acme-1");
  e.org.set_value("");
  await e.save(cx);
  assert.equal("org" in projects()[0], false);
  assert.deepEqual(host.closeCalls, ["ov1"]);
});

test("Org field: a bad slug shows the L3 error and saves nothing", async () => {
  const state = {};
  const e = await open(null, { state });
  e.name.set_value("Acme"); e.repos.set_value(repo); e.org.set_value("Bad Org");
  await e.save(cx);
  assert.match(e.error, /Org must be a slug/);
  assert.equal(projects().length, 0);
  assert.deepEqual(host.closeCalls, []);
});

test("Open lessons: file present -> enabled, one click runs open -t on the org lessons.md", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state, files: [LESSONS("acme-1")] });
  assert.equal(e.lessonsReady(), true);
  assert.equal(rec(() => findNode(render(e), "lessons-note")), undefined, "no org note when the org file is there");
  openLessons(e).args.on_click[0]({}, cx);
  await until(() => host.calls.length === 1, "open was called");
  assert.deepEqual(host.calls, [["open", "-t", LESSONS("acme-1")]]);
});

test("Open lessons: file absent -> disabled with 'none yet', a click does nothing", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state });
  rec(() => { render(e); assert.ok(globalThis.__rec.texts.some((t) => t.includes("none yet"))); });
  openLessons(e).args.on_click[0]({}, cx);
  await drain();
  assert.deepEqual(host.calls, []);
});

test("Open lessons: a project without an org, and a new project, are disabled", async () => {
  const { state, id } = await savedWith(undefined);
  const e = await open(id, { state, files: [LESSONS("acme-1")] });
  rec(() => { render(e); assert.ok(globalThis.__rec.texts.some((t) => t.includes("none yet"))); });
  openLessons(e).args.on_click[0]({}, cx);
  const n = await open(null, { files: [LESSONS("acme-1")] });
  n.org.set_value("acme-1");
  openLessons(n).args.on_click[0]({}, cx);
  await drain();
  assert.deepEqual(host.calls, []);
});

test("Open lessons: the Org input must equal the saved org: change or clear disables, restoring re-enables", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state, files: [LESSONS("acme-1"), LESSONS("other")] });
  for (const v of ["other", ""]) {
    e.org.set_value(v);
    openLessons(e).args.on_click[0]({}, cx);
    await drain();
    assert.deepEqual(host.calls, [], `org input ${JSON.stringify(v)}`);
  }
  e.org.set_value(" acme-1 ");
  openLessons(e).args.on_click[0]({}, cx);
  await until(() => host.calls.length === 1, "restored org opens again");
  assert.deepEqual(host.calls, [["open", "-t", LESSONS("acme-1")]]);
});

test("creates nothing: renders add no reads, and the only call is the one open", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state, files: [LESSONS("acme-1")] });
  const before = host.reads.length;
  render(e); render(e);
  assert.equal(host.reads.length, before, "render does no I/O");
  assert.deepEqual(host.reads.filter((p) => p.includes("lessons.md") && p.includes("/orgs/")), [LESSONS("acme-1")], "one org existence read, on open");
  openLessons(e).args.on_click[0]({}, cx);
  await until(() => host.calls.length === 1, "open was called");
  await drain();
  assert.deepEqual(host.calls, [["open", "-t", LESSONS("acme-1")]], "no write, no other exec");
});

test("the existence read repaints when it finishes: first render dimmed, then a notify, then enabled", async () => {
  const { state, id } = await savedWith("acme-1");
  let release;
  const gate = new Promise((r) => { release = r; });
  host = globalThis.__host = { ...globalThis.__host, props: { overlay: "ov1", projectEdit: id }, state, readTextFile: async () => { await gate; return "# lessons\n"; }, calls: [], closeCalls: [] };
  cx = { timer: { after() {} }, notified: 0, notify() { cx.notified++; }, spawn(fn) { return Promise.resolve().then(() => fn(cx)); } };
  const e = new ProjectEditor(cx);
  rec(() => { render(e); assert.ok(globalThis.__rec.texts.some((t) => t.includes("none yet")), "dimmed before the read ends"); });
  assert.equal(cx.notified, 0);
  release();
  await until(() => cx.notified === 2, "a repaint was requested per probe (org and project)");
  rec(() => { render(e); assert.ok(!globalThis.__rec.texts.some((t) => t.includes("none yet")), "enabled after"); });
  assert.equal(e.lessonsReady(), true);
});

test("a dialog closed before the read ends is not repainted", async () => {
  const { state, id } = await savedWith("acme-1");
  let release;
  const gate = new Promise((r) => { release = r; });
  host = globalThis.__host = { ...globalThis.__host, props: { overlay: "ov1", projectEdit: id }, state, readTextFile: async () => { await gate; return "x"; }, calls: [], closeCalls: [], closeOverlay() {} };
  cx = { timer: { after() {} }, notified: 0, notify() { cx.notified++; }, spawn(fn) { return Promise.resolve().then(() => fn(cx)); } };
  const e = new ProjectEditor(cx);
  e.close();
  release();
  await until(() => e.lessonsChecked, "read finished");
  assert.equal(cx.notified, 0);
});

const dim = (e) => rec(() => { render(e); return globalThis.__rec.texts.slice(); });

test("Project lessons: file present -> enabled, one click runs open -t on projects/<id>/lessons.md", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state, files: [PROJECT_LESSONS(id)] });
  assert.ok(!dim(e).some((t) => t.includes("none yet")) || dim(e).filter((t) => t.includes("none yet")).length === 1, "only the org note may say none yet");
  assert.equal(e.projectLessonsReady(), true);
  projectLessons(e).args.on_click[0]({}, cx);
  await until(() => host.calls.length === 1, "open was called");
  assert.deepEqual(host.calls, [["open", "-t", PROJECT_LESSONS(id)]]);
});

test("Project lessons: file absent -> disabled with 'none yet', a click does nothing", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state });
  assert.equal(e.projectLessonsReady(), false);
  assert.ok(rec(() => { render(e); return findNode(render(e), "project-lessons-note"); }), "a note sits next to the button");
  assert.ok(dim(e).filter((t) => t.includes("none yet")).length >= 2, "both notes say none yet");
  projectLessons(e).args.on_click[0]({}, cx);
  await drain();
  assert.deepEqual(host.calls, []);
});

test("Project lessons: a new project is disabled with 'save the project first'", async () => {
  const n = await open(null, { files: [PROJECT_LESSONS("P-X")] });
  assert.equal(n.projectLessonsReady(), false);
  assert.ok(dim(n).some((t) => t.includes("none yet (save the project first)")));
  projectLessons(n).args.on_click[0]({}, cx);
  await drain();
  assert.deepEqual(host.calls, []);
  assert.equal(host.reads.filter((p) => p.includes("projects/")).length, 0, "no project path is read for a new project");
});

test("Project lessons: exactly one read at open, none during renders, a later file does not enable it", async () => {
  const { state, id } = await savedWith("acme-1");
  const files = [];
  const e = await open(id, { state, files });
  const reads = () => host.reads.filter((p) => p === PROJECT_LESSONS(id)).length;
  assert.equal(reads(), 1);
  files.push(PROJECT_LESSONS(id));
  render(e); render(e); render(e);
  await drain();
  assert.equal(reads(), 1, "render does no I/O");
  assert.equal(e.projectLessonsReady(), false, "a file that appears later shows after reopening");
});

test("Project lessons: independent of the org button (org absent, project present)", async () => {
  const { state, id } = await savedWith(undefined);
  const e = await open(id, { state, files: [PROJECT_LESSONS(id)] });
  assert.equal(e.projectLessonsReady(), true);
  assert.equal(e.lessonsReady(), false);
  openLessons(e).args.on_click[0]({}, cx);
  projectLessons(e).args.on_click[0]({}, cx);
  await until(() => host.calls.length === 1, "only the project one opened");
  await drain();
  assert.deepEqual(host.calls, [["open", "-t", PROJECT_LESSONS(id)]]);
});

test("Project lessons: a rejected read leaves the dialog usable and the button disabled", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state });
  host.readTextFile = async () => { throw new Error("denied"); };
  const f = new ProjectEditor(cx);
  await until(() => f.projectLessonsChecked === true, "the check ended");
  assert.equal(f.projectLessonsReady(), false);
  assert.doesNotThrow(() => render(f));
});

test("the org button is labelled 'Org lessons' and still opens the org file", async () => {
  const { state, id } = await savedWith("acme-1");
  const e = await open(id, { state, files: [LESSONS("acme-1")] });
  assert.ok(dim(e).includes("Org lessons"));
  assert.ok(dim(e).includes("Project lessons"));
  assert.ok(!dim(e).includes("Open lessons"));
  openLessons(e).args.on_click[0]({}, cx);
  await until(() => host.calls.length === 1, "open was called");
  assert.deepEqual(host.calls, [["open", "-t", LESSONS("acme-1")]]);
});

// ---- Release squad (S7): owner-only, a DROPDOWN of this machine's squads (no free text). Saved, cleared by "None", a missing saved squad kept and flagged.
const AGENTS = (...ids) => ({ agents: [{ id: "lead", name: "Lead", command: "claude", soul: "", instructions: "" }], squads: ids.map((id) => ({ id, name: id.toUpperCase(), version: 1, leader: "lead", members: [] })) });
const withSquads = (state, ...ids) => { state["drover.agents"] = AGENTS(...ids); return state; };
const optionIds = (e) => e.squadOptions().map((o) => o.id);
const savedSquad = async (squad, ids = ["ship-it", "other"]) => {
  const state = withSquads({}, ...ids);
  const e = await open(null, { state });
  e.name.set_value("Acme"); e.repos.set_value(repo);
  if (squad !== undefined) e.pickSquad(squad, cx);
  await e.save(cx);
  return { state, id: state["drover.projects"]?.[0]?.id };
};
const squadRow = (e, id) => rec(() => { e.squadMenu = true; return findNode(render(e), `squad-opt-${id || "none"}`); });

test("Release squad dropdown: options are 'None' first, then this machine's squads; nothing else", async () => {
  const e = await open(null, { state: withSquads({}, "ship-it", "other") });
  assert.deepEqual(optionIds(e), ["", "ship-it", "other"]);
  assert.match(e.squadOptions()[0].label, /^None \(no release hand-off\)$/);
  assert.ok(squadRow(e, "ship-it") && squadRow(e, "other") && squadRow(e, ""), "a row is drawn for each option");
});

test("Release squad dropdown: free text is not possible (no input for it)", async () => {
  const e = await open(null, { state: withSquads({}, "ship-it") });
  assert.equal(e.releaseSquad, undefined);
  assert.equal(rec(() => { render(e); return globalThis.__rec.inputs.some((i) => i.placeholder?.includes("squad id")); }), false);
  e.pickSquad("not-a-local-squad", cx); // a value that is not an option is ignored
  assert.equal(e.squad, "");
});

test("Release squad dropdown: picking a squad saves its id on a new project; None (or no pick) saves no key", async () => {
  assert.equal((await savedSquad("ship-it")).state["drover.projects"][0].release_squad, "ship-it");
  assert.equal("release_squad" in (await savedSquad("")).state["drover.projects"][0], false);
  assert.equal("release_squad" in (await savedSquad(undefined)).state["drover.projects"][0], false);
});

test("Release squad dropdown: a row click picks the squad and closes the menu", async () => {
  const state = withSquads({}, "ship-it", "other");
  const e = await open(null, { state });
  squadRow(e, "other").args.on_click[0]({}, cx);
  assert.equal(e.squad, "other");
  assert.equal(e.squadMenu, false);
});

test("Release squad dropdown: loaded from the project, kept by other edits, cleared by None", async () => {
  const { state, id } = await savedSquad("ship-it");
  const e = await open(id, { state });
  assert.equal(e.squad, "ship-it");
  e.name.set_value("Acme 2");
  await e.save(cx);
  assert.equal(projects()[0].release_squad, "ship-it");
  const f = await open(id, { state });
  f.pickSquad("", cx);
  await f.save(cx);
  assert.equal("release_squad" in projects()[0], false);
});

test("Release squad dropdown: a saved squad that is not on this machine shows as '<id> (missing)', is flagged, and is kept on save", async () => {
  const { state, id } = await savedSquad("ship-it");
  withSquads(state, "other"); // ship-it is gone from the local squads
  const e = await open(id, { state });
  const miss = e.squadOptions().find((o) => o.id === "ship-it");
  assert.deepEqual([miss.label, miss.missing], ["ship-it (missing)", true]);
  assert.equal(e.squad, "ship-it");
  assert.ok(rec(() => { render(e); return globalThis.__rec.texts.some((t) => t.includes("not one of this machine")); }), "a note says so");
  e.name.set_value("Acme 3");
  await e.save(cx);
  assert.equal(projects()[0].release_squad, "ship-it", "not silently cleared");
  const f = await open(id, { state });
  f.pickSquad("", cx); // the owner may still choose None
  await f.save(cx);
  assert.equal("release_squad" in projects()[0], false);
});

test("Release squad dropdown: the dialog shows its label and the current choice", async () => {
  const e = await open(null, { state: withSquads({}, "ship-it") });
  assert.ok(dim(e).some((t) => t.includes("Release squad")));
  e.pickSquad("ship-it", cx);
  assert.ok(dim(e).some((t) => t.includes("SHIP-IT")), "the trigger shows the squad's name");
});
