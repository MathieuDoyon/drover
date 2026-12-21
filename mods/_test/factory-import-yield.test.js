// QA18 round 2 (T-MXTQH021C7Q): the native QuickJS continuation budget makes the factory Import click
// hang unless large hashes are sliced by real macrotask yields. Node is too fast to catch that, so this
// test instruments hash work and the injected yielder instead of wall-clock timing.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { factoryTree } from "../_lib/factory-export.js";
import * as HE from "../_lib/herd-export.js";
import * as FV from "../_lib/factory-view.js";
const { sha256, stableJson, soulHash, sha256Async, soulHashAsync, setHashProbe } = HE;
const { importView, confirmImport, prewarmImport, catalogDigest } = FV;

const C1 = "a".repeat(40);
const URL1 = "https://github.com/acme/factory/tree/main/factory";
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const snap = (files, over = {}) => ({ files, commit: C1, url: URL1, fetchedAt: NOW, lastTry: NOW, state: "fresh", stale: false, error: null, ...over });

function largeFactory() {
  // Near the schema ceiling in both directions: 300 catalog entries and long launch commands (about 1.2 MB total).
  const agents = [];
  const souls = { _herd: `# Herd rules\n${"shared rule text\n".repeat(4300)}` }; // about 73k, under the 100k soul cap
  for (let i = 0; i < 199; i++) {
    const id = `a${i}`;
    agents.push({ id, name: `Agent ${i}`, command: `claude ${"x".repeat(3990)}`, soul: id, version: 1 });
    souls[id] = `# Soul: Agent ${i} (role ${i})\n${`instruction ${i} text\n`.repeat(80)}`;
  }
  const squads = [];
  for (let i = 0; i < 99; i++) squads.push({ id: `s${i}`, name: `Squad ${i}`, leader: "a0", members: [{ agent: `a${(i % 190) + 1}`, role: "member" }], version: 1 });
  const made = factoryTree({ agents, squads }, { souls, name: "Large" });
  assert.equal(made.ok, true, JSON.stringify(made.errors));
  return made.files;
}

const emptyCfg = () => ({ agents: [], squads: [] });
const emptyFacts = () => ({ envIds: new Set(), home: "/home/me", localSouls: {}, localSoulTexts: {}, supported: 1 });

test("the large factory confirm path slices hash work with yields and leaves no large synchronous hash miss", async () => {
  const events = [];
  if (typeof setHashProbe === "function") setHashProbe((e) => events.push(e));
  let yieldCount = 0;
  const yielder = async () => { yieldCount++; events.push({ kind: "yield" }); };
  try {
    const cfg = emptyCfg();
    const ctx = emptyFacts();
    const snapshot = snap(largeFactory());
    if (typeof prewarmImport === "function") await prewarmImport(cfg, snapshot, ctx, yielder);
    const first = importView(cfg, snapshot, ctx, {});
    assert.equal(first.canImport, true, first.why);
    const applied = confirmImport(first, cfg, snapshot, ctx);
    assert.equal(applied.error, undefined, applied.error);
    assert.equal(applied.stale, undefined);
    assert.equal(applied.config.agents.length, 199);
    assert.equal(applied.config.squads.length, 99);
    assert.equal(catalogDigest(snapshot), catalogDigest({ ...snapshot, files: { ...snapshot.files } }));

    assert.ok(yieldCount > 0, "the large import confirm flow never yields to the native event loop");
    assert.equal(typeof setHashProbe, "function", "the hash probe seam is missing: large synchronous work cannot be bounded or measured");
    assert.equal(typeof prewarmImport, "function", "the import path has no async hash preparation step");
    assert.ok(events.some((e) => e.kind === "yield"), "the import preparation never yields to the native event loop");
    for (const e of events.filter((x) => x.kind === "async-chunk")) assert.ok(e.bytes > 0 && e.bytes <= 16384, `async hash chunk ${e.bytes} is outside the bounded slice`);
    const largeSyncMisses = events.filter((e) => e.kind === "sync-hash" && !e.hit && e.bytes > 65536);
    assert.deepEqual(largeSyncMisses.map((e) => e.bytes), [], "a large hash still ran synchronously inside the preview/confirm flow");

    // A continuous-work model: only synchronous hash misses cost unbounded JS time. A yield or an async chunk closes a segment.
    let cur = 0, worst = 0;
    for (const e of events) {
      if (e.kind === "yield") { worst = Math.max(worst, cur); cur = 0; continue; }
      if (e.kind === "async-chunk" || (e.kind === "sync-hash" && !e.hit)) cur += e.bytes;
    }
    worst = Math.max(worst, cur);
    assert.ok(worst <= 65536, `largest unyielded synchronous hash segment is ${worst} bytes`);

    // Memoization is not just a yield trick: the same large catalog and plan inputs are not hashed again in the confirm rounds.
    const bigInputs = new Set(events.filter((e) => e.kind === "async-input" && e.bytes > 65536).map((e) => e.input));
    assert.ok(bigInputs.size >= 2, "the large synthetic factory did not exercise large inputs");
    const repeatedBigSync = events.filter((e) => e.kind === "sync-hash" && !e.hit && e.bytes > 65536).length;
    assert.equal(repeatedBigSync, 0, "large inputs escaped the content memo in a later round");
  } finally { if (typeof setHashProbe === "function") setHashProbe(null); }
});

test("async sha256 and soulHash match node:crypto across chunk boundaries, unicode and lone surrogates", async () => {
  const pair = "😀";
  const digest = (x) => crypto.createHash("sha256").update(x, "utf8").digest("hex");
  for (const n of [16382, 16383, 16384]) {
    const text = `${"a".repeat(n)}${pair}${"é".repeat(9000)}\uD800x\uDC00\uD800`;
    assert.equal(await sha256Async(text), digest(text));
    assert.equal(await sha256Async(`${text}y`, async () => {}), digest(`${text}y`));
    assert.equal(await soulHashAsync(text, "herd\n"), digest(`${text}\nherd\n`));
    assert.equal(await soulHashAsync("soul\n", text), digest(`soul\n\n${text}`));
    assert.equal(sha256(text), digest(text));
    assert.equal(soulHash(text, "herd\n"), digest(`${text}\nherd\n`));
  }
});

test("small-plan tokens are byte-identical to the legacy full-row token formula", () => {
  const agents = [{ id: "a0", name: "Agent 0", command: "claude", soul: "a0", version: 1 }];
  const souls = { a0: "# Soul: Agent 0 (role)\nshort text\n", _herd: "rules\n" };
  const made = factoryTree({ agents, squads: [] }, { souls, name: "Small" });
  assert.equal(made.ok, true);
  const snapshot = snap(made.files);
  const v = importView(emptyCfg(), snapshot, emptyFacts(), {});
  const legacy = sha256(stableJson({ v: 1, commit: snapshot.commit, url: snapshot.url, plan: v.plan.token, rows: sha256(stableJson(v.plan.rows)) }));
  assert.equal(v.token, legacy);
  assert.equal(importView(emptyCfg(), snapshot, emptyFacts(), {}).token, legacy);
  assert.notEqual(importView(emptyCfg(), snap({ ...made.files, "agents/a0.md": `${made.files["agents/a0.md"]}x` }), emptyFacts(), {}).token, legacy);
});

test("long-content tokens keep the old behavior matrix: stable rebuilds, any content or pick mutation changes the token", async () => {
  const files = largeFactory();
  const cfg = emptyCfg();
  const ctx = emptyFacts();
  const one = importView(cfg, snap(files), ctx, {});
  const two = importView(cfg, snap({ ...files }), ctx, {});
  assert.equal(one.token, two.token);
  const changed = { ...files, "agents/a7.md": `${files["agents/a7.md"]}x` };
  assert.notEqual(importView(cfg, snap(changed), ctx, {}).token, one.token);
  assert.notEqual(importView(cfg, snap(files), ctx, { "agent:a7": { action: "skip" } }).token, one.token);
});
