// F6 review round 1 (T-MXTQGZLC3XI): the soul writer is all-or-nothing, and a soul an import adds is the one a launch reads.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

register("./hooks.js", import.meta.url);
globalThis.__host = { props: {}, state: {}, notified: [], closeCalls: [] };
const IO = await import("../_lib/io.js");
const R = await import("../_lib/runs.js");
const HE = await import("../_lib/herd-export.js");

let app, hm, dataSouls, modSouls, host, failAt, rmFail, rmCalls;
const put = (dir, name, text) => fs.writeFileSync(path.join(dir, `${name}.md`), text);
beforeEach(() => {
  app = fs.mkdtempSync(path.join(os.tmpdir(), "fs-app-")); hm = fs.mkdtempSync(path.join(os.tmpdir(), "fs-home-"));
  modSouls = path.join(app, "mods/drover-agents/souls"); dataSouls = path.join(hm, ".config/drover-herdr/souls");
  fs.mkdirSync(modSouls, { recursive: true });
  put(modSouls, "_herd", "mod herd"); put(modSouls, "wrangler", "mod wrangler");
  failAt = Infinity; rmFail = false; rmCalls = [];
  let n = 0;
  host = globalThis.__host = {
    appHome: app, home: hm, props: {}, state: {}, notified: [],
    readTextFile: async (p) => { try { return fs.readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } },
    // create-only, like the host: an existing file is refused; the Nth write fails with ENOSPC
    writeTextFile: async (p, text, expected) => {
      if (++n >= failAt) throw Object.assign(new Error("full"), { code: "ENOSPC" });
      if (expected === null && fs.existsSync(p)) throw Object.assign(new Error("exists"), { code: "EEXIST" });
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
