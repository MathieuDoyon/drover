// T-MWO2HFFHWRB Rev 3: the shipped drover layout. Shape only (no app is launched): unique ids, only documented node types and fields.
// T-MXWC4G0Q985: the drover column is the single Room + Tasks view; the Needs you page and the switch are out of the default layout (both mods stay for compatibility/standalone use).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const doc = JSON.parse(readFileSync(new URL("../_layouts/drover.json", import.meta.url), "utf8"));
const walk = (n, out = []) => { out.push(n); for (const c of n.children ?? []) walk(c, out); return out; };
const nodes = walk(doc);
const byId = (id) => nodes.find((n) => n.id === id);
const TYPES = ["block", "row", "column", "stack"];
const NODE_FIELDS = ["id", "type", "size", "min", "max", "hidden", "children", "content", "active", "header", "background", "resizable", "padding", "gap", "window_drag"];
const ROOT_ONLY = ["titlebar", "traffic_lights", "terminal_padding", "divider"];

test("node ids are unique", () => {
  const ids = nodes.map((n) => n.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test("only documented node types and fields", () => {
  for (const n of nodes) {
    assert.ok(TYPES.includes(n.type), `${n.id}: type ${n.type}`);
    for (const k of Object.keys(n)) assert.ok(NODE_FIELDS.includes(k) || (n === doc && ROOT_ONLY.includes(k)), `${n.id}: field ${k}`);
    if (n.type === "block") assert.ok(n.content, `${n.id}: a block has content`);
  }
});

test("the drover column holds only Room and Tasks, in that order: no switch, no Needs you page (T-MXWC4G0Q985)", () => {
  const col = byId("drover");
  assert.equal(col.type, "column");
  assert.deepEqual(col.children.map((c) => c.id), ["drover-room", "drover-tasks"], "the single Room + Tasks view; the Needs you page is redundant with the t3 inbox");
  for (const id of ["drover-room", "drover-tasks"]) {
    assert.deepEqual(byId(id).size, { weight: 1 }, id);
    assert.equal(byId(id).min, 120, id);
    assert.ok(!byId(id).hidden, id);
  }
  assert.equal(byId("drover-switch"), undefined, "no drover-switch block in the default layout (the mod stays for compatibility layouts)");
  assert.equal(byId("drover-needs"), undefined, "no drover-needs block in the default layout (the mod stays as a standalone page)");
  assert.ok(!nodes.some((n) => n.content?.mod === "drover-switch" || n.content?.mod === "drover-needs"), "no block of either mod anywhere in the layout");
  assert.ok(!col.hidden, "the column id stays `drover`: the Tasks capsule toggles it");
});

test("every id the default layout's navigation needs exists in the layout", () => {
  for (const id of ["drover", "drover-room", "drover-tasks"]) assert.ok(byId(id), id);
  // needsnav's room page also emits layout.hide on drover-needs for compatibility layouts; a hide on an id
  // the layout does not have is a no-op, so the default layout carries no drover-needs block.
});

test("S1: drover-nav is the first child of root, 76 px, chrome background, and the drag area under the traffic lights", () => {
  assert.equal(doc.children[0].id, "nav");
  const nav = byId("nav");
  assert.equal(nav.type, "block");
  assert.deepEqual(nav.size, { px: 76 });
  assert.equal(nav.content.mod, "drover-nav");
  assert.equal(nav.background, "chrome");
  assert.equal(nav.window_drag, true, "the strip under the traffic lights drags the window, like the tab bar");
  assert.deepEqual(doc.children.slice(1).map((c) => c.id), ["sidebar", "work"], "the sidebar and the work column are unchanged");
  assert.deepEqual(doc.traffic_lights, [12, 16], "the lights stay at the top left, over the nav");
});

test("S1: the right mod sidebar and the panel column stay in the layout", () => {
  for (const id of ["sidebar", "panel", "drover"]) assert.ok(byId(id), id);
});

// ---- FP1: the page shell. One stack around the CENTER only; later stories must not need to touch the layout.
const inside = (root, id) => walk(root).some((n) => n.id === id);
const PAGE_IDS = ["agents", "work", "runs", "sources", "projects", "wakeups", "squads", "artifacts"].map((x) => `page-${x}`); // `work` and `agents` are already node ids (the work column, the sidebar list)

test("FP1: a `pages` stack has one child per page, agents first and active, artifacts last as a slot", () => {
  const pages = byId("pages");
  assert.equal(pages.type, "stack");
  assert.equal(pages.active, "page-agents");
  assert.deepEqual(pages.children.map((c) => c.id), PAGE_IDS);
});

test("FP1: agents holds today's tabs and main (and the panel); the other children hold one screen each", () => {
  const agents = byId("page-agents");
  for (const id of ["tabs", "main", "panel"]) assert.ok(inside(agents, id), `${id} is in the agents child`);
  assert.equal(agents.content, undefined, "a container, not a block");
  const one = { "page-work": "drover-board", "page-runs": "drover-runs", "page-wakeups": "drover-wakeups", "page-projects": "drover-projects", "page-squads": "drover-agents" };
  for (const [id, mod] of Object.entries(one)) assert.ok(walk(byId(id)).some((n) => n.content?.mod === mod), `${id} shows ${mod}`);
  assert.deepEqual(byId("sources-body").children.map((c) => [c.id, c.content.mod]), [["sources-github", "drover-github"], ["sources-jira", "drover-jira"]], "Sources is one page with a GitHub | Jira switch");
  assert.deepEqual(byId("sources-body").children.map((c) => c.content.props), [{ page: "sources" }, { page: "sources" }], "only the page blocks carry the page prop that turns the switch on");
  assert.deepEqual([byId("page-sources").type, byId("sources-body").type, byId("sources-body").active], ["column", "stack", "sources-github"]);
  assert.deepEqual([byId("page-artifacts").type, byId("page-artifacts").content], ["block", { mod: "drover-artifacts" }], "Artifacts is its own mod, no longer a drover-nav slot");
});

test("FP1: the right Drover column, the left sidebar, the nav and the status row stay OUTSIDE the stack", () => {
  const pages = byId("pages");
  for (const id of ["drover", "drover-room", "drover-tasks", "sidebar", "nav", "status"]) assert.equal(inside(pages, id), false, `${id} is outside pages`);
  assert.equal(inside(byId("work-body"), "pages") && inside(byId("work-body"), "drover"), true, "pages and the Drover column are siblings of one row");
  assert.deepEqual(byId("work-body").children.map((c) => c.id), ["pages", "drover"]);
});

test("FP1: no tab is created by the shell; the sidebar keeps its id for layout.hide / layout.show", () => {
  assert.equal(byId("sidebar").type, "column");
  assert.ok(byId("drover") && byId("panel") && byId("main"));
});

// TR1 fix round 1 (F1): a Files / Changes selector sits above the panel's views.
test("TR1: the right column holds a selector block (a copy of drover-tabs, part panel-tabs) above its Files / Changes stack", () => {
  const panel = byId("panel");
  assert.deepEqual(panel.children.map((c) => c.id), ["panel-head", "panel-body"]);
  assert.equal(byId("panel-head").content.mod, "drover-tabs");
  assert.deepEqual(byId("panel-head").content.props, { part: "panel-tabs" });
  assert.deepEqual(byId("panel-head").size, { px: 48 });
  assert.deepEqual(byId("panel-body").children.map((c) => c.id), ["files", "changes"]);
  assert.equal(byId("browser"), undefined, "Browser tab is removed");
  assert.equal(nodes.some((n) => n.content?.props?.part === "browser-na"), false, "no browser-na part in layout");
});

// T-MXTFCP5TN5O: the hand-built agent sidebar is a block of the sidebar list, hidden until Settings > Interface > Agent sidebar turns it on.
test("agent sidebar: a hidden `agent-sidebar` block of drover-t3-inbox sits in sidebar-lists beside the native spaces and agents", () => {
  const lists = byId("sidebar-lists");
  assert.deepEqual(lists.children.map((c) => c.id), ["spaces", "agents", "agent-sidebar"]);
  const b = byId("agent-sidebar");
  assert.equal(b.hidden, true, "off by default: today's sidebar");
  assert.deepEqual(b.content, { mod: "drover-t3-inbox", props: { menu: "drover-t3-menu", newMenu: "new-menu" } });
  assert.deepEqual(b.size, { weight: 1 });
  assert.ok(!byId("spaces").hidden && !byId("agents").hidden);
});
