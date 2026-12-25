// F6 review round 1 (T-MXTQGZLC3XI): the soul writer is all-or-nothing, and a soul an import adds is the one a launch reads.
import { test, beforeEach } from "node:test";
import { tempdir } from "./tempdirs.js";
import assert from "node:assert/strict";
import { register } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const IO = await import("../_lib/io.js");
const R = await import("../_lib/runs.js");
const HE = await import("../_lib/herd-export.js");

let app, hm, dataSouls, modSouls, host, failAt, rmFail, rmCalls, writes;
const put = (dir, name, text) => fs.writeFileSync(path.join(dir, `${name}.md`), text);
beforeEach(() => {
  app = tempdir("fs-app-"); hm = tempdir("fs-home-");
  modSouls = path.join(app, "mods/drover-agents/souls"); dataSouls = path.join(hm, ".config/drover-herdr/souls");
  fs.mkdirSync(modSouls, { recursive: true });
  put(modSouls, "_herd", "mod herd"); put(modSouls, "wrangler", "mod wrangler");
  failAt = Infinity; rmFail = false; rmCalls = [];
  writes = 0;
  host = globalThis.__host = {
    appHome: app, home: hm, props: {}, state: {}, notified: [],
    readTextFile: async (p) => { try { return fs.readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } },
    // create-only, like the host: an existing file is refused; the Nth write fails with ENOSPC
    writeTextFile: async (p, text, expected) => {
      if (++writes === failAt) throw Object.assign(new Error("full"), { code: "ENOSPC" });
      if (expected === null && fs.existsSync(p)) throw Object.assign(new Error("exists"), { code: "EEXIST" });
      // like the host: a string `expected` must still be the file's text
      if (typeof expected === "string" && fs.readFileSync(p, "utf8") !== expected) throw Object.assign(new Error("changed"), { code: "ECHANGED" });
      fs.writeFileSync(p, text);
    },
    exec: async (cmd, args) => {
      if (cmd.endsWith("drover-workfolder")) { fs.mkdirSync(args[1], { recursive: true }); return { code: 0 }; }
      if (cmd === "rm") { rmCalls.push(args); if (rmFail) return { code: 1, stderr: "denied" }; for (const f of args.filter((a) => !a.startsWith("-"))) fs.rmSync(f, { force: true }); return { code: 0 }; }
      return { code: 0 };
    },
  };
});

test("writeSouls: a failed write keeps every file it created and counts them; nothing is deleted", async () => {
  failAt = 2;
  const r = await IO.factoryServices.writeSouls([{ name: "a", text: "A" }, { name: "b", text: "B" }]);
  assert.match(r.error, /ENOSPC/);
  assert.equal(r.retained, 1);
  assert.equal(fs.readFileSync(path.join(dataSouls, "a.md"), "utf8"), "A");
  assert.deepEqual(rmCalls, []);
});

test("writeSouls: an existing file is never overwritten; the file created before it is kept", async () => {
  fs.mkdirSync(dataSouls, { recursive: true });
  put(dataSouls, "b", "MINE");
  const r = await IO.factoryServices.writeSouls([{ name: "a", text: "A" }, { name: "b", text: "B" }]);
  assert.ok(r.error);
  assert.equal(fs.readFileSync(path.join(dataSouls, "b.md"), "utf8"), "MINE");
  assert.equal(r.retained, 1);
  assert.deepEqual(rmCalls, []);
});

test("writeSouls: success reports the created names; the service has no remover", async () => {
  const r = await IO.factoryServices.writeSouls([{ name: "a", text: "A" }, { name: "b", text: "B" }]);
  assert.deepEqual(r, { created: ["a", "b"] });
  assert.equal(IO.factoryServices.removeSouls, undefined);
  assert.deepEqual(rmCalls, []);
});

test("a soul an import adds is the one a launch prompt names: data dir first, mod dir otherwise (no agent starts)", async () => {
  await IO.factoryServices.writeSouls([{ name: "mine", text: "my own" }, { name: "wrangler", text: "my wrangler" }]);
  const dirs = await IO.soulDirs(["mine", "wrangler", "_herd"]);
  assert.equal(dirs.mine, dataSouls);
  assert.equal(dirs.wrangler, dataSouls);
  assert.equal(dirs._herd, modSouls, "no data _herd: the mod one");
  const ctx = { drover: "/d", souls: modSouls, soulDirs: dirs };
  const lead = { id: "mine", name: "Mine", soul: "mine", command: "claude", instructions: "" };
  const prompt = R.leaderPrompt({ id: "T-1", title: "t", desc: "" }, lead, [], ctx);
  assert.ok(prompt.includes(`${dataSouls}/mine.md`), prompt.slice(0, 300));
  assert.ok(prompt.includes(`${modSouls}/_herd.md`));
  const old = R.leaderPrompt({ id: "T-1", title: "t", desc: "" }, lead, [], { drover: "/d", souls: modSouls });
  assert.ok(old.includes(`${modSouls}/mine.md`), "without soulDirs the old path is used (unchanged callers)");
});

test("Share fingerprints read the data-dir soul first, as launch does", async () => {
  fs.mkdirSync(dataSouls, { recursive: true });
  put(dataSouls, "wrangler", "my wrangler");
  assert.equal((await IO.localSoulHashes(["wrangler"])).wrangler, HE.soulHash("my wrangler", "mod herd"));
});

// ---- T-MY0X5FGK5CQ: replace writes (guarded) and the rollback

const dataText = (n) => fs.readFileSync(path.join(dataSouls, `${n}.md`), "utf8");
const seed = (o) => { fs.mkdirSync(dataSouls, { recursive: true }); for (const [n, t] of Object.entries(o)) put(dataSouls, n, t); };

test("writeSouls: a replace writes only when the file still holds the previewed text, and reports the previous text", async () => {
  seed({ a: "OLD A" });
  const r = await IO.factoryServices.writeSouls([{ name: "a", text: "NEW A", replace: true, expected: "OLD A" }, { name: "b", text: "B" }]);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.created, ["a", "b"], "every name written");
  assert.deepEqual(r.replaced, [{ name: "a", previous: "OLD A", text: "NEW A" }]);
  assert.equal(dataText("a"), "NEW A");
});

test("writeSouls: a file edited after the preview is not overwritten; nothing is written and the answer is stale", async () => {
  seed({ a: "EDITED AFTER PREVIEW", c: "C OLD" });
  const r = await IO.factoryServices.writeSouls([{ name: "n", text: "N" }, { name: "c", text: "C NEW", replace: true, expected: "C OLD" }, { name: "a", text: "NEW A", replace: true, expected: "OLD A" }]);
  assert.equal(r.stale, true);
  assert.ok(r.error);
  assert.equal(dataText("a"), "EDITED AFTER PREVIEW");
  assert.equal(dataText("c"), "C OLD", "checked before any write");
  assert.equal(fs.existsSync(path.join(dataSouls, "n.md")), false);
  assert.deepEqual(rmCalls, []);
});

test("writeSouls: a failure after a replace puts the previous text back when the file still holds what this import wrote", async () => {
  seed({ a: "OLD A" });
  failAt = 2; // the second write fails
  const r = await IO.factoryServices.writeSouls([{ name: "a", text: "NEW A", replace: true, expected: "OLD A" }, { name: "b", text: "B" }]);
  assert.match(r.error, /ENOSPC/);
  assert.deepEqual(r.restored, ["a"]);
  assert.deepEqual(r.left, []);
  assert.equal(dataText("a"), "OLD A");
});

test("restoreSouls: a replaced file that changed since this import wrote it is left alone and named", async () => {
  seed({ a: "OLD A", b: "OLD B" });
  const w = await IO.factoryServices.writeSouls([{ name: "a", text: "NEW A", replace: true, expected: "OLD A" }, { name: "b", text: "NEW B", replace: true, expected: "OLD B" }]);
  put(dataSouls, "b", "THE OWNER EDITED B AFTER THE IMPORT");
  const back = await IO.factoryServices.restoreSouls(w.replaced);
  assert.deepEqual(back.restored, ["a"]);
  assert.deepEqual(back.left, ["b"]);
  assert.match(back.message, /b\.md/);
  assert.equal(dataText("a"), "OLD A");
  assert.equal(dataText("b"), "THE OWNER EDITED B AFTER THE IMPORT");
});

test("restoreSouls: a failure while writing back fails safe: the file is named, never deleted", async () => {
  seed({ a: "OLD A" });
  const w = await IO.factoryServices.writeSouls([{ name: "a", text: "NEW A", replace: true, expected: "OLD A" }]);
  failAt = writes + 1; // the write back fails
  const back = await IO.factoryServices.restoreSouls(w.replaced);
  assert.deepEqual(back.restored, []);
  assert.deepEqual(back.left, ["a"]);
  assert.equal(dataText("a"), "NEW A");
  assert.deepEqual(rmCalls, []);
});

test("writeSouls: a replace of a file that is gone is refused (stale), never created by surprise", async () => {
  const r = await IO.factoryServices.writeSouls([{ name: "ghost", text: "X", replace: true, expected: "was here" }]);
  assert.equal(r.stale, true);
  assert.equal(fs.existsSync(path.join(dataSouls, "ghost.md")), false);
});

// ---- fix round 1: a soul that only exists as the legacy installed file

test("facts: a soul read from the legacy installed file is marked legacy; a data copy wins and is not", async () => {
  seed({ wrangler: "DATA wrangler" });
  const f = await IO.factoryServices.facts({ agents: [{ id: "wrangler", soul: "wrangler" }], squads: [] }, null);
  assert.equal(f.localSoulTexts.wrangler, "DATA wrangler");
  assert.deepEqual(f.legacySouls, ["_herd"], "only _herd comes from the installed mod folder");
});

test("writeSouls: a legacy replace writes a data copy (create-only) and never touches the installed file; restore puts the old text in the data copy", async () => {
  const r = await IO.factoryServices.writeSouls([{ name: "wrangler", text: "NEW", replace: true, expected: "mod wrangler", legacy: true }]);
  assert.equal(r.error, undefined);
  assert.equal(dataText("wrangler"), "NEW");
  assert.equal(fs.readFileSync(path.join(modSouls, "wrangler.md"), "utf8"), "mod wrangler", "the installed file is untouched");
  const back = await IO.factoryServices.restoreSouls(r.replaced);
  assert.deepEqual(back.restored, ["wrangler"]);
  assert.equal(dataText("wrangler"), "mod wrangler");
  assert.equal(fs.readFileSync(path.join(modSouls, "wrangler.md"), "utf8"), "mod wrangler");
});

test("writeSouls: a legacy replace is stale when a data copy appeared or the installed text changed since the preview", async () => {
  seed({ wrangler: "A DATA COPY APPEARED" });
  let r = await IO.factoryServices.writeSouls([{ name: "wrangler", text: "NEW", replace: true, expected: "mod wrangler", legacy: true }]);
  assert.equal(r.stale, true);
  assert.equal(dataText("wrangler"), "A DATA COPY APPEARED");
  fs.rmSync(path.join(dataSouls, "wrangler.md"));
  put(modSouls, "wrangler", "installed text changed");
  r = await IO.factoryServices.writeSouls([{ name: "wrangler", text: "NEW", replace: true, expected: "mod wrangler", legacy: true }]);
  assert.equal(r.stale, true);
  assert.equal(fs.existsSync(path.join(dataSouls, "wrangler.md")), false);
});

// ---- fix round 2: the host's own guard refuses after the preflight read

test("writeSouls: a file edited between the preflight and the first host write is stale, nothing is overwritten, earlier replaces are put back", async () => {
  fs.mkdirSync(dataSouls, { recursive: true }); put(dataSouls, "wrangler", "OLD");
  const real = host.writeTextFile; let n = 0;
  host.writeTextFile = async (p, t, e) => { if (++n === 1) fs.writeFileSync(path.join(dataSouls, "wrangler.md"), "EDITED"); return real(p, t, e); };
  const r = await IO.factoryServices.writeSouls([{ name: "wrangler", text: "NEW", replace: true, expected: "OLD" }]);
  assert.equal(r.stale, true);
  assert.equal(dataText("wrangler"), "EDITED", "the owner's edit is untouched");
  assert.match(r.error, /wrangler\.md changed since the preview/);
});

test("writeSouls: a late refusal after a first replace puts that replace back and keeps a created file, and is stale", async () => {
  fs.mkdirSync(dataSouls, { recursive: true }); put(dataSouls, "wrangler", "OLD"); put(dataSouls, "_herd", "OLDH");
  const real = host.writeTextFile; let n = 0;
  host.writeTextFile = async (p, t, e) => { if (++n === 2) fs.writeFileSync(path.join(dataSouls, "_herd.md"), "EDITED"); return real(p, t, e); };
  const r = await IO.factoryServices.writeSouls([
    { name: "wrangler", text: "NEW", replace: true, expected: "OLD" },
    { name: "_herd", text: "NEWH", replace: true, expected: "OLDH" },
  ]);
  assert.equal(r.stale, true);
  assert.deepEqual(r.restored, ["wrangler"]);
  assert.equal(dataText("wrangler"), "OLD");
  assert.equal(dataText("_herd"), "EDITED");
  assert.match(r.error, /Put back the previous text of wrangler\.md/);
});

test("writeSouls: a legacy data copy that appears after the preflight is stale and untouched", async () => {
  const real = host.writeTextFile; let n = 0;
  host.writeTextFile = async (p, t, e) => { if (++n === 1) { fs.mkdirSync(dataSouls, { recursive: true }); fs.writeFileSync(path.join(dataSouls, "wrangler.md"), "APPEARED"); } return real(p, t, e); };
  const r = await IO.factoryServices.writeSouls([{ name: "wrangler", text: "NEW", replace: true, expected: "mod wrangler", legacy: true }]);
  assert.equal(r.stale, true);
  assert.equal(dataText("wrangler"), "APPEARED");
  assert.equal(fs.readFileSync(path.join(modSouls, "wrangler.md"), "utf8"), "mod wrangler");
});

test("writeSouls: a failing disk (not a changed file) is still a plain error, not stale", async () => {
  fs.mkdirSync(dataSouls, { recursive: true }); put(dataSouls, "wrangler", "OLD");
  failAt = writes + 1;
  const r = await IO.factoryServices.writeSouls([{ name: "wrangler", text: "NEW", replace: true, expected: "OLD" }]);
  assert.equal(r.stale, undefined);
  assert.match(r.error, /Could not write the souls/);
});
