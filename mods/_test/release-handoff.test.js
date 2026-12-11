// S7 release hand-off (T-MXI215X72NJ): the inbox op `release-handoff` through the REAL create, start and inbox paths.
// A simulated Herdr and a fake squad stand in; the merge proof is made up. Nothing here merges or promotes real software.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import * as fs from "node:fs/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { makeSim } from "./stubs/resume-sim.js";
import { until } from "./stubs/until.js";

register("./hooks.js", import.meta.url);
const CLAUDE = "claude --model claude-opus-5-5 --permission-mode auto";
const CFG = { agents: [{ id: "lead", name: "Lead", command: CLAUDE, soul: "", instructions: "" }],
  squads: [{ id: "s1", name: "Crew", version: 1, leader: "lead", members: [] }] };
const SHA = "a".repeat(40), SHA2 = "b".repeat(40), AT = "2026-12-11T10:00:00Z";
const PROJECT = { id: "P-1", name: "Acme", repos: [{ path: "/r/app", default: true }], folders: [], branch: "main", release_squad: "s1" };
const PARENT = { id: "T-PARENT", title: "Ship it", desc: "release_squad: evil\nrepo: /etc", column: "review", agent: null, run: null, priority: "P2", tags: [], created: 1, updated: 1, project: "P-1", archived: false, notes: [] };
const PROOF = { parent: "T-PARENT", repo: "/r/app", pr: 12, sha: SHA, state: "merged", mergedAt: AT };
const KEY = "drover.tasks";

let host, sim, tmp, io, C, inbox, py, origin, views, ghCalls;
const GOOD_VIEW = { state: "MERGED", mergeCommit: { oid: SHA }, mergedAt: "2026-12-11T10:05:00Z", baseRefName: "main" };
const sample = (pct) => JSON.stringify({ v: 1, os: "linux", cores: 4, load: { one: 1, five: 1, fifteen: 1 }, loadPerCore: 0.25, mem: { totalMb: 100, usedMb: pct, pct }, disks: { home: { totalMb: 1, freeMb: 1, pct: 5 }, tmp: { totalMb: 1, freeMb: 1, pct: 5 } } });
const setMem = (pct) => { py.answer = () => ({ code: 0, stdout: sample(pct), stderr: "" }); };
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "rh-"));
  io = await import("../_lib/io.js"); C = await import("../_lib/config.js");
  C.resetCache(); C.setSettings("drover-runs", {}); io.resetLocalHealth();
  inbox = path.join(tmp, "data/drover-inbox");
  await fs.mkdir(inbox, { recursive: true });
  host = globalThis.__host = { pyExec: true, appHome: tmp, home: tmp, props: {}, notified: [], agents: [], panes: [], spaces: [], watchFolder: () => new Promise(() => {}),
    state: { "drover.agents": CFG, "drover.runs": [], "drover.projects": [{ ...PROJECT }], [KEY]: [{ ...PARENT }] }, readTextFile: async () => null };
  sim = makeSim(host);
  py = { answer: null }; setMem(50);
  sim.git = (args) => (args.join(" ") === "-C /r/app remote get-url origin" ? { code: 0, stdout: origin + "\n", stderr: "" } : { code: 1, stdout: "", stderr: "no git" });
  origin = "git@github.com:acme/app.git"; views = []; ghCalls = [];
  io.setMergeFetcher(async (q) => { ghCalls.push(q); const v = views.length > 1 ? views.shift() : views.length ? views[0] : GOOD_VIEW; if (v instanceof Error) throw v; return v; });
  const base = host.exec;
  host.exec = async (cmd, args, opts) => (cmd === "python3" ? py.answer() : base(cmd, args, opts));
});
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

const tasks = () => host.state[KEY];
const children = () => tasks().filter((t) => t.parent === "T-PARENT");
const runs = () => host.state["drover.runs"];
const handoff = (over = {}) => io.releaseHandoff({ op: "release-handoff", ...PROOF, from: "", ...over });
const squad = (over) => { host.state["drover.agents"] = { ...CFG, squads: over }; };

test("a valid merge proof makes one linked child, records parent repo PR SHA and time, starts the squad once, never touches the parent", async () => {
  const before = JSON.stringify(tasks().find((t) => t.id === "T-PARENT"));
  const r = await handoff();
  assert.match(r, /^ok: T-\w+ release started R-/);
  assert.equal(children().length, 1);
  const c = children()[0];
  assert.equal(c.parent, "T-PARENT");
  assert.equal(c.project, "P-1");
  assert.equal(c.title, "Release app #12");
  for (const part of ["/r/app", "#12", SHA, GOOD_VIEW.mergedAt]) assert.ok(c.desc.includes(part), `desc has ${part}`); // the time is GitHub's, not the caller's
  assert.deepEqual([c.release.key, c.release.started], [`/r/app#12@${SHA}`, true]);
  assert.match(c.release.run, /^R-/);
  assert.equal(runs().filter((x) => x.task === c.id).length, 1, "one run");
  assert.deepEqual(runs()[0].runner, { kind: "squad", id: "s1" });
  assert.equal(JSON.stringify(tasks().find((t) => t.id === "T-PARENT")), before, "the parent card is byte-equal: not moved, no issue, no note");
});

test("a replay (retry, restart, second Drover) makes no second child and no second start", async () => {
  await handoff();
  const snap = JSON.stringify([tasks(), runs()]);
  for (let i = 0; i < 3; i++) assert.match(await handoff(), /^ok: .*already handed off/);
  assert.equal(JSON.stringify([tasks(), runs()]), snap);
});

test("a restart reloads from the store: same answer, still one child and one run", async () => {
  await handoff();
  const saved = JSON.parse(JSON.stringify(host.state));
  host.state = JSON.parse(JSON.stringify(saved)); // a new process reads only what was saved
  io.resetLocalHealth();
  assert.match(await handoff(), /already handed off/);
  assert.equal(children().length, 1);
  assert.equal(runs().length, 1);
});

test("a project without release_squad: nothing changes, nothing starts", async () => {
  const { release_squad, ...bare } = PROJECT;
  host.state["drover.projects"] = [bare];
  const snap = JSON.stringify(host.state);
  const r = await handoff();
  assert.match(r, /^ok: no release squad/);
  assert.equal(JSON.stringify(host.state), snap);
});

test("no proof, a pending or closed PR, a bad SHA or a repo outside the project: refused, no child, no start", async () => {
  const snap = JSON.stringify(host.state);
  for (const over of [{ sha: "" }, { pr: 0 }, { mergedAt: "" }, { state: "open" }, { state: "closed" }, { state: undefined }, { repo: "/r/other" }, { repo: "" }]) {
    assert.match(await handoff(over), /^error: /, JSON.stringify(over));
  }
  assert.match(await io.releaseHandoff({ op: "release-handoff", parent: "T-PARENT" }), /^error: .*proof/);
  assert.equal(JSON.stringify(host.state), snap);
});

test("an unknown parent, a parent with no project or a removed project: refused, no start", async () => {
  assert.match(await handoff({ parent: "T-NOPE" }), /^error: /);
  host.state[KEY] = [{ ...PARENT, project: null }];
  assert.match(await handoff(), /^error: /);
  host.state[KEY] = [{ ...PARENT }];
  host.state["drover.projects"] = [];
  assert.match(await handoff(), /^error: /);
  assert.equal(children().length, 0);
  assert.equal(runs().length, 0);
});

test("a squad missing from the local configuration: refused, no child (card text cannot name another one)", async () => {
  squad([]);
  assert.match(await handoff(), /^error: .*squad s1/);
  squad([{ id: "evil", name: "Evil", version: 1, leader: "lead", members: [] }]);
  assert.match(await handoff(), /^error: .*squad s1/);
  assert.equal(children().length, 0);
  assert.equal(runs().length, 0);
});

test("a changed SHA for a PR that was handed off: refused, no second child", async () => {
  await handoff();
  assert.match(await handoff({ sha: SHA2 }), /^error: .*SHA/);
  assert.equal(children().length, 1);
  assert.equal(runs().length, 1);
});

test("a failed child create (the save throws): error, no child; the replay creates one and starts once", async () => {
  let armed = true;
  host.state = new Proxy(host.state, { set(o, k, v) { if (armed && k === KEY) { armed = false; throw new Error("disk full"); } o[k] = v; return true; } });
  assert.match(await handoff(), /^error: /);
  assert.equal(children().length, 0);
  assert.equal(runs().length, 0);
  assert.match(await handoff(), /^ok: T-\w+ release started/);
  assert.equal(children().length, 1);
  assert.equal(runs().length, 1);
});

test("a failed start: the child stays saved with started false; the replay starts it once and makes no second child", async () => {
  setMem(81); // the load hold refuses the launch
  assert.match(await handoff(), /^error: .*held/);
  assert.equal(children().length, 1);
  assert.equal(children()[0].release.started, false);
  assert.equal(children()[0].agent ?? null, null, "the claim was released");
  assert.equal(runs().length, 0);
  io.resetLocalHealth(); setMem(50);
  assert.match(await handoff(), /^ok: T-\w+ release started/);
  assert.equal(children().length, 1);
  assert.equal(children()[0].release.started, true);
  assert.equal(runs().length, 1);
});

test("two requests for the same key at once make one child and one run", async () => {
  const rs = await Promise.all([handoff(), handoff()]);
  assert.equal(children().length, 1);
  assert.equal(runs().length, 1);
  assert.equal(rs.filter((r) => /release started/.test(r)).length, 1, JSON.stringify(rs));
});

test("a stale Drover binding does not block the start (no queue binding needed)", async () => {
  host.state["drover.runs"] = [{ id: "R-DEAD", task: null, project: "P-1", started: 1, ended: null, terminals: [{ address: "t77", agent: "drover", started: 1 }] }]; // t77 is not alive
  host.state["drover.bind"] = { "P-1": 1 }; // an old reservation
  assert.match(await handoff({ from: "t77" }), /^ok: T-\w+ release started/); // the gone coordinator is dropped, the run still starts
  assert.equal(children().length, 1);
  assert.equal(runs().filter((x) => x.task === children()[0].id).length, 1);
  assert.equal(runs()[runs().length - 1].reportTo ?? null, null);
});

test("a card that is Ready for another reason is not hijacked: the key finds only cards this op made", async () => {
  host.state[KEY] = [{ ...PARENT }, { id: "T-FAKE", title: "Release app #12", desc: SHA, parent: "T-PARENT", project: "P-1", column: "todo", notes: [], tags: [], priority: "P2", archived: false, created: 1, updated: 1 }];
  assert.match(await handoff(), /^ok: T-\w+ release started/);
  assert.equal(children().filter((t) => t.release).length, 1);
  assert.equal(tasks().find((t) => t.id === "T-FAKE").release, undefined);
});

test("the inbox: PROTOCOL is 6 and the op answers through a request file", async () => {
  assert.equal((await import("../_lib/store.js")).PROTOCOL, 6);
  const cx = { notify() {}, timer: { every() {} }, spawn: (fn) => Promise.resolve().then(() => fn(cx)).catch(() => {}) };
  let n = 0;
  const send = async (cmd) => {
    io.watchInbox(cx); // the test's folder watch never fires: one loop pass for each request
    const name = `${Math.floor(Date.now() / 1000)}-${++n}`;
    writeFileSync(path.join(inbox, `${name}.json`), JSON.stringify(cmd));
    return until(() => existsSync(path.join(inbox, `${name}.result`)) && readFileSync(path.join(inbox, `${name}.result`), "utf8"), `answer ${name}`);
  };
  assert.equal(await send({ op: "protocol" }), "ok: protocol 6");
  assert.match(await send({ op: "release-handoff", ...PROOF, from: "" }), /^ok: T-\w+ release started/);
  assert.match(await send({ op: "release-handoff", ...PROOF, from: "" }), /already handed off/);
  assert.match(await send({ op: "release-handoff", ...PROOF, state: "open", from: "" }), /^error: /);
  assert.equal(children().length, 1);
});

// ---- GitHub verifies the merge (fail closed): the caller's proof is a claim, GitHub's answer is the fact.
const nothingMade = () => { assert.equal(children().length, 0); assert.equal(runs().length, 0); };

test("verify: the query is gh pr view <n> -R <owner/repo> from the project's own remote, never from the request", async () => {
  await handoff({ repo: "/r/app" });
  assert.deepEqual(ghCalls[0], { slug: "acme/app", pr: 12 });
  assert.ok(ghCalls.length >= 2, "checked before the create and again before the start");
});

test("verify: an OPEN or CLOSED PR on GitHub is refused even when the caller says merged; nothing made", async () => {
  for (const state of ["OPEN", "CLOSED"]) {
    views = [{ ...GOOD_VIEW, state }];
    assert.match(await handoff(), /^error: .*(merged|pending|closed)/i, state);
  }
  nothingMade();
});

test("verify: a merge SHA that differs from GitHub's is refused; nothing made", async () => {
  views = [{ ...GOOD_VIEW, mergeCommit: { oid: SHA2 } }];
  assert.match(await handoff(), /^error: .*SHA/);
  nothingMade();
});

test("verify: a PR merged into another branch than the project's base is refused", async () => {
  views = [{ ...GOOD_VIEW, baseRefName: "dev" }];
  assert.match(await handoff(), /^error: .*branch/i);
  nothingMade();
});

test("verify: a gh error, a timeout, no login or an unparseable answer fails closed; nothing made", async () => {
  for (const v of [new Error("gh: not logged in"), new Error("timeout"), "not json", null, [], { state: "MERGED" }]) {
    views = [v];
    assert.match(await handoff(), /^error: /, String(v));
  }
  nothingMade();
});

test("verify: a remote that is not a GitHub remote, or is missing, fails closed and gh is never called", async () => {
  for (const o of ["/local/bare.git", "https://example.com/acme/app.git", "https://tok:x@github.com/acme/app.git", ""]) {
    origin = o;
    assert.match(await handoff(), /^error: .*remote/i, o);
  }
  sim.git = () => ({ code: 128, stdout: "", stderr: "fatal: no such remote" });
  assert.match(await handoff(), /^error: .*remote/i);
  assert.equal(ghCalls.length, 0);
  nothingMade();
});

test("verify: the child records GitHub's merge time, not the caller's", async () => {
  await handoff({ mergedAt: "2020-01-01T00:00:00Z" });
  assert.ok(children()[0].desc.includes("2026-12-11T10:05:00Z"));
  assert.ok(!children()[0].desc.includes("2020-01-01"));
});

test("verify: merged at the first check, open at the second: the child stays saved, no start; the replay checks again and then starts", async () => {
  views = [GOOD_VIEW, { ...GOOD_VIEW, state: "OPEN" }];
  assert.match(await handoff(), /^error: /);
  assert.equal(children().length, 1);
  assert.equal(children()[0].release.started, false);
  assert.equal(runs().length, 0);
  const before = ghCalls.length;
  views = [GOOD_VIEW];
  assert.match(await handoff(), /^ok: T-\w+ release started/);
  assert.ok(ghCalls.length > before, "the replay asked GitHub again");
  assert.equal(children().length, 1);
  assert.equal(runs().length, 1);
});

test("verify: an already handed-off key answers without asking GitHub", async () => {
  await handoff();
  const n = ghCalls.length;
  assert.match(await handoff(), /already handed off/);
  assert.equal(ghCalls.length, n);
});

// ---- review 1: launch-boundary revalidation, durable attempt, key without parent, structured evidence.
const opens = () => sim.calls.filter(([op]) => op === "tab.new" || op === "space.new");
const child0 = () => children()[0];

test("F3: a request from a second parent for an existing key answers 'already handed off by <child>' and makes nothing", async () => {
  await handoff();
  host.state[KEY] = [...tasks(), { ...PARENT, id: "T-SECOND" }];
  const snap = JSON.stringify([tasks(), runs()]);
  assert.match(await handoff({ parent: "T-SECOND" }), new RegExp(`^ok: already handed off by ${child0().id}`));
  assert.equal(JSON.stringify([tasks(), runs()]), snap);
});

test("F3: the owner reparents the release child, the original Drover retries: still one hand-off", async () => {
  await handoff();
  host.state[KEY] = tasks().map((t) => (t.release ? { ...t, parent: null } : t));
  assert.match(await handoff(), /already handed off by T-/);
  assert.equal(tasks().filter((t) => t.release).length, 1);
  assert.equal(runs().length, 1);
});

// A change made while launch prepares (lessons read, work folder, env check): the hook at the first process creation must see it.
const changeDuringPrep = (mutate) => {
  let fired = false;
  host.readTextFile = async () => { if (!fired) { fired = true; host.state["drover.projects"] = [mutate({ ...PROJECT })]; } return null; };
  return () => fired;
};
for (const [name, mutate] of [["the repo is removed from the project", (p) => ({ ...p, repos: [{ path: "/r/other", default: true }] })], ["release_squad is cleared", ({ release_squad, ...p }) => p], ["release_squad names another squad", (p) => ({ ...p, release_squad: "other" })], ["the base branch changes", (p) => ({ ...p, branch: "dev" })]]) {
  test(`F1: ${name} while the launch prepares: no process is created, the child stays, no attempt is recorded`, async () => {
    const fired = changeDuringPrep(mutate);
    assert.match(await handoff(), /^error: /);
    assert.ok(fired(), "the change happened during the launch preparation");
    assert.equal(opens().length, 0, "no tab.new / space.new");
    assert.equal(runs().length, 0);
    assert.equal(child0().release.attempt, undefined);
    assert.equal(child0().release.started, false);
    assert.equal(child0().agent ?? null, null, "the claim was released");
  });
}

test("F2: a member opens, then the leader fails: the attempt is on the card; the replay is refused (launch result unknown) and opens nothing", async () => {
  squad([{ id: "s1", name: "Crew", version: 1, leader: "lead", members: [{ agent: "lead", role: "Inspector" }] }]);
  let n = 0;
  sim.onOpen = () => { if (++n === 2) throw new Error("herdr: tab.new failed"); };
  assert.match(await handoff(), /^error: /);
  assert.equal(sim.terms.size, 1, "the member's terminal exists");
  assert.equal(typeof child0().release.attempt.at, "number");
  assert.equal(child0().release.started, false);
  assert.equal(child0().release.evidence.outcome, "launch-unknown");
  const before = JSON.stringify([tasks(), runs()]);
  assert.match(await handoff(), /^error: .*launch result unknown.*Needs you/);
  assert.equal(sim.terms.size, 1, "no second process");
  assert.equal(opens().length, 2, "no new open was even tried");
  assert.equal(JSON.stringify([tasks(), runs()]), before);
});

test("F2: a refusal before the hook ran (the load hold) leaves no attempt and stays retryable; the evidence says refused", async () => {
  setMem(81);
  assert.match(await handoff(), /^error: .*held/);
  assert.equal(child0().release.attempt, undefined);
  assert.equal(child0().release.evidence.outcome, "refused");
  io.resetLocalHealth(); setMem(50);
  assert.match(await handoff(), /^ok: T-\w+ release started/);
  assert.equal(child0().release.attempt, undefined, "a successful launch clears the attempt");
  assert.equal(opens().length, 1);
});

test("F4: the saved evidence is structured, written by the op, and links the key and the run", async () => {
  await handoff();
  const r = child0().release, e = r.evidence;
  assert.deepEqual([r.key, r.started, r.attempt], [`/r/app#12@${SHA}`, true, undefined]);
  assert.deepEqual({ ...e.verified, checkedAt: typeof e.verified.checkedAt }, { slug: "acme/app", baseRefName: "main", mergeCommit: SHA, mergedAt: GOOD_VIEW.mergedAt, checkedAt: "number" });
  assert.deepEqual([e.phase, e.env, e.actor, e.approvals, e.checks, e.outcome], ["prepare-watch", "none", "unknown", "none", "unknown", "started"]);
  assert.equal(r.run, runs()[0].id);
});

test("F4: card text and the edit command cannot write or change the release record", async () => {
  await handoff();
  const S = await import("../_lib/store.js");
  const before = JSON.stringify(child0().release);
  const r = S.applyCommand(tasks(), { op: "edit", id: child0().id, release: { key: "x", started: false, evidence: { outcome: "started" } }, desc: "release: {}" });
  assert.equal(JSON.stringify(r.tasks.find((t) => t.id === child0().id).release), before);
});

// ---- review 2: the verified base is bound across the op; a loser never rewrites a finished outcome; archiving frees a stuck key.
test("R2-1: the project's branch changes main->dev during the SECOND GitHub fetch: no process is created", async () => {
  let n = 0;
  io.setMergeFetcher(async (q) => { ghCalls.push(q); if (++n === 2) host.state["drover.projects"] = [{ ...PROJECT, branch: "dev" }]; return GOOD_VIEW; });
  assert.match(await handoff(), /^error: /);
  assert.equal(opens().length, 0);
  assert.equal(runs().length, 0);
  assert.equal(child0().release.attempt, undefined);
});

test("R2-2: a losing request whose second fetch fails after the winner finished leaves outcome 'started' and started true", async () => {
  let n = 0, release;
  const gate = new Promise((r) => { release = r; });
  io.setMergeFetcher(async (q) => { ghCalls.push(q); if (++n === 4) { await gate; throw new Error("gh: network"); } return GOOD_VIEW; });
  const a = handoff(), b = handoff();
  const ra = await a;
  assert.match(ra, /^ok: T-\w+ release started/);
  assert.equal(n, 4, "the loser is waiting in its second fetch");
  release();
  assert.match(await b, /^error: /);
  const r = child0().release;
  assert.deepEqual([r.started, r.evidence.outcome, r.attempt], [true, "started", undefined]);
  assert.equal(children().length, 1);
  assert.equal(runs().length, 1);
});

test("R2-2: a losing start that is refused by the claim guard does not rewrite the winner's evidence", async () => {
  const a = handoff(), b = handoff();
  const rs = await Promise.all([a, b]);
  assert.equal(rs.filter((x) => /release started/.test(x)).length, 1);
  assert.deepEqual([child0().release.started, child0().release.evidence.outcome], [true, "started"]);
});

test("R2-3: after a launch-unknown the owner archives the stuck child: a fresh hand-off then proceeds with a new child", async () => {
  squad([{ id: "s1", name: "Crew", version: 1, leader: "lead", members: [{ agent: "lead", role: "Inspector" }] }]);
  let n = 0;
  sim.onOpen = () => { if (++n === 2) throw new Error("herdr: tab.new failed"); };
  assert.match(await handoff(), /^error: /);
  assert.match(await handoff(), /launch result unknown/, "held until the owner acts");
  const stuck = child0().id;
  host.state[KEY] = tasks().map((t) => (t.id === stuck ? { ...t, archived: true } : t));
  sim.onOpen = null;
  assert.match(await handoff(), /^ok: T-\w+ release started/);
  const live = tasks().filter((t) => t.release && !t.archived);
  assert.equal(live.length, 1);
  assert.notEqual(live[0].id, stuck);
  assert.equal(tasks().filter((t) => t.release).length, 2);
});

test("R3: archiving a STARTED release child keeps its key: the same or another parent gets 'already handed off', no new card, no start", async () => {
  await handoff();
  const id = child0().id;
  host.state[KEY] = [...tasks().map((t) => (t.id === id ? { ...t, archived: true } : t)), { ...PARENT, id: "T-SECOND" }];
  const snap = JSON.stringify([tasks(), runs()]), tabs = opens().length;
  assert.match(await handoff(), new RegExp(`^ok: already handed off by ${id}`));
  assert.match(await handoff({ parent: "T-SECOND" }), new RegExp(`^ok: already handed off by ${id}`));
  assert.equal(JSON.stringify([tasks(), runs()]), snap);
  assert.equal(opens().length, tabs);
});
