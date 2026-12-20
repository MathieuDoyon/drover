// TR2-small (T-MXTPTXQKTFR): pure unit tests for per-space saved actions and Review dock commands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS_KEY, spaceKey, validateAction, actionsFor, addAction, removeAction, actionTabArgs, reviewCommands } from "../drover-tabs/actions.js";

test("ACTIONS_KEY is drover.space_actions", () => {
  assert.equal(ACTIONS_KEY, "drover.space_actions");
});

test("spaceKey scopes by machine+folder, falls back to id, and returns null without either", () => {
  assert.equal(spaceKey({ id: "s1", folder: "/work/a", machine: null }), "/work/a");
  assert.equal(spaceKey({ id: "s1", folder: "/work/a", machine: "build-box" }), "build-box:/work/a");
  assert.notEqual(spaceKey({ id: "s1", folder: "/work/a", machine: null }), spaceKey({ id: "s2", folder: "/work/a", machine: "build-box" }));
  assert.equal(spaceKey({ id: "s1", folder: "", machine: null }), "id:s1");
  assert.equal(spaceKey({}), null);
  assert.equal(spaceKey(null), null);
});

test("validateAction trims name and command, rejects empty, control chars, and oversized input", () => {
  assert.deepEqual(validateAction("  Tests  ", "  npm test  "), { ok: true, value: { name: "Tests", command: "npm test" } });
  assert.equal(validateAction("", "npm test").ok, false);
  assert.equal(validateAction("Tests", "   ").ok, false);
  assert.equal(validateAction("Bad\nName", "npm test").ok, false);
  assert.equal(validateAction("Tests", "npm test\nrm -rf /").ok, false);
  assert.equal(validateAction("x".repeat(81), "npm test").ok, false);
  assert.equal(validateAction("Tests", "x".repeat(1001)).ok, false);
});

test("actionsFor reads safely (null/bad store, prototype keys) and normalizes entries", () => {
  const sp = { id: "s1", folder: "/work/a" };
  assert.deepEqual(actionsFor(null, sp), []);
  assert.deepEqual(actionsFor({}, sp), []);
  assert.deepEqual(actionsFor({}, { id: "x", folder: "constructor" }), []);
  assert.deepEqual(actionsFor({}, { id: "x", folder: "__proto__" }), []);
  const dirty = {
    "/work/a": [
      { id: "a1", name: " Test ", command: " npm test " },
      { id: "bad1", name: "", command: "ls" },
      { name: "Lint", command: "npm run lint" },
      null,
    ],
  };
  const got = actionsFor(dirty, sp);
  assert.equal(got.length, 2);
  assert.deepEqual(got[0], { id: "a1", name: "Test", command: "npm test" });
  assert.equal(got[1].name, "Lint");
  assert.equal(got[1].command, "npm run lint");
  assert.ok(typeof got[1].id === "string" && got[1].id.length > 0);
});

test("addAction and removeAction persist per space without mutating input", () => {
  const s1 = { id: "s1", folder: "/work/a" };
  const s2 = { id: "s2", folder: "/work/b" };
  const orig = {};
  const r1 = addAction(orig, s1, { name: "Tests", command: "npm test" }, () => "id1");
  assert.equal(r1.ok, true);
  assert.deepEqual(orig, {}, "input not mutated");
  assert.deepEqual(actionsFor(r1.store, s1), [{ id: "id1", name: "Tests", command: "npm test" }]);
  assert.deepEqual(actionsFor(r1.store, s2), [], "isolated per space");

  const r2 = addAction(r1.store, s2, { name: "Dev", command: "npm run dev" }, () => "id2");
  assert.equal(r2.ok, true);
  assert.equal(actionsFor(r2.store, s1).length, 1);
  assert.equal(actionsFor(r2.store, s2).length, 1);

  assert.equal(addAction(r2.store, s1, { name: "", command: "ls" }).ok, false);
  assert.equal(addAction(r2.store, null, { name: "X", command: "ls" }).ok, false);

  const after = removeAction(r2.store, s1, "id1");
  assert.equal(actionsFor(r2.store, s1).length, 1, "input not mutated");
  assert.deepEqual(actionsFor(after, s1), []);
  assert.equal(Object.hasOwn(after, "/work/a"), false, "empty space key dropped");
  assert.equal(actionsFor(after, s2).length, 1, "other space untouched");
});

test("actionTabArgs builds tab.new args with shell command in the space", () => {
  assert.deepEqual(
    actionTabArgs({ id: "s1", folder: "/work/a" }, { id: "a1", name: "Tests", command: "npm test && echo ok" }),
    { name: "Tests", space: "s1", folder: "/work/a", argv: ["sh", "-c", "npm test && echo ok"] }
  );
  assert.deepEqual(
    actionTabArgs({ id: "s1" }, { id: "a1", name: "Shell", command: "ls" }),
    { name: "Shell", space: "s1", argv: ["sh", "-c", "ls"] }
  );
});

test("reviewCommands opens Changes exclusively, keeps panel open if already shown, and refuses without git or right_column", () => {
  assert.deepEqual(
    reviewCommands({ drover: true, panel: false, rightColumn: true, hasGit: true }),
    [["layout.hide", { id: "drover" }], ["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]
  );
  assert.deepEqual(
    reviewCommands({ drover: false, panel: false, rightColumn: true, hasGit: true }),
    [["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]
  );
  assert.deepEqual(
    reviewCommands({ drover: false, panel: true, rightColumn: true, hasGit: true }),
    [["layout.select", { stack: "panel-body", child: "changes" }]],
    "already open on Files: switches to Changes instead of hiding the panel"
  );
  assert.deepEqual(
    reviewCommands({ drover: true, panel: true, rightColumn: true, hasGit: true }),
    [["layout.hide", { id: "drover" }], ["layout.select", { stack: "panel-body", child: "changes" }]]
  );
  assert.deepEqual(reviewCommands({ drover: true, panel: false, rightColumn: true, hasGit: false }), []);
  assert.deepEqual(reviewCommands({ drover: true, panel: false, rightColumn: false, hasGit: true }), []);
});

test("addAction enforces the MAX_ACTIONS (30) cap per space", () => {
  const sp = { id: "s1", folder: "/work/cap" };
  let store = {};
  for (let i = 0; i < 30; i++) {
    const r = addAction(store, sp, { name: `A${i}`, command: `echo ${i}` }, () => `id${i}`);
    assert.equal(r.ok, true, `action ${i} succeeds`);
    store = r.store;
  }
  assert.equal(actionsFor(store, sp).length, 30);
  const over = addAction(store, sp, { name: "A30", command: "echo 30" }, () => "id30");
  assert.equal(over.ok, false);
  assert.match(over.error, /30/);
});

test("addAction guards against __proto__ key via own property definition", () => {
  const sp = { id: "s1", folder: "__proto__" };
  const r = addAction({}, sp, { name: "Safe", command: "echo ok" }, () => "p1");
  assert.equal(r.ok, true);
  assert.equal(Object.getPrototypeOf(r.store), Object.prototype, "prototype not mutated");
  assert.equal(Object.hasOwn(r.store, "__proto__"), true, "stored as own property");
  assert.deepEqual(actionsFor(r.store, sp), [{ id: "p1", name: "Safe", command: "echo ok" }]);
});
