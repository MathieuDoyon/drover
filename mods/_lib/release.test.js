import { test } from "node:test";
import assert from "node:assert/strict";
import { releaseDecision, releaseKey, githubSlug, verifyMerge } from "./release.js";

const SHA = "a".repeat(40);
const project = { id: "P-1", name: "Acme", repos: [{ path: "/r/app", default: true }], release_squad: "ship-it" };
const squads = [{ id: "ship-it" }, { id: "other" }];
const parent = { id: "T-PARENT", project: "P-1" };
const proof = { repo: "/r/app", pr: 12, sha: SHA, state: "merged", mergedAt: "2026-12-11T10:00:00Z" };
const decide = (over = {}) => releaseDecision({ project, squads, parent, proof, tasks: [parent], ...over });
const child = (over = {}) => ({ id: "T-CHILD", parent: "T-PARENT", project: "P-1", release: { key: releaseKey("/r/app", 12, SHA), ...over } });

test("the key is repo#pr@sha", () => assert.equal(releaseKey("/r/app", 12, SHA), `/r/app#12@${SHA}`));

test("valid project, squad and proof, no child: create", () => {
  const d = decide();
  assert.equal(d.outcome, "create");
  assert.equal(d.key, `/r/app#12@${SHA}`);
});

test("a child with the key and no start: start it, never create a second", () => {
  const c = child();
  const d = decide({ tasks: [parent, c] });
  assert.deepEqual([d.outcome, d.child], ["start", "T-CHILD"]);
});

test("a child with the key and a start: none (retry, restart, second Drover)", () => {
  assert.equal(decide({ tasks: [parent, child({ started: 1 })] }).outcome, "none");
});

test("an ARCHIVED child frees the key only while its hand-off is unfinished; a STARTED hand-off keeps its key", () => {
  assert.deepEqual([decide({ tasks: [parent, { ...child({ started: 1 }), archived: true }] }).outcome, decide({ tasks: [parent, { ...child({ started: true }), archived: true }] }).child], ["none", "T-CHILD"]);
  const second = { id: "T-SECOND", project: "P-1" };
  assert.equal(decide({ parent: second, tasks: [parent, second, { ...child({ started: true }), archived: true }] }).outcome, "none", "another parent too");
  assert.equal(decide({ tasks: [parent, { ...child({ attempt: { at: 1 } }), archived: true }] }).outcome, "create", "archived launch-unknown: freed");
  assert.equal(decide({ tasks: [parent, { ...child(), archived: true }] }).outcome, "create", "archived, never attempted: freed");
  assert.equal(decide({ tasks: [parent, { ...child({ attempt: { at: 1 } }), archived: false }] }).outcome, "refuse", "unarchived: still held");
  const other = (over) => ({ ...child(), archived: true, release: { key: releaseKey("/r/app", 12, "b".repeat(40)), ...over } });
  assert.equal(decide({ tasks: [parent, other({ started: true })] }).outcome, "refuse", "an archived STARTED card of another SHA still blocks");
  assert.equal(decide({ tasks: [parent, other({ attempt: { at: 1 } })] }).outcome, "create", "an archived unfinished card of another SHA does not");
});

test("no release_squad: none, not a refusal (the legacy chain stays)", () => {
  const { release_squad, ...bare } = project;
  assert.equal(decide({ project: bare }).outcome, "none");
});

test("no or invalid proof: refuse", () => {
  const bad = [undefined, null, {}, { ...proof, repo: "" }, { ...proof, pr: 0 }, { ...proof, pr: "12" }, { ...proof, pr: 1.5 }, { ...proof, sha: "abc" }, { ...proof, sha: "A".repeat(40) }, { ...proof, sha: "g".repeat(40) }, { ...proof, mergedAt: "" }, { ...proof, mergedAt: "soon" }];
  for (const p of bad) {
    const d = decide({ proof: p });
    assert.equal(d.outcome, "refuse", JSON.stringify(p));
    assert.match(d.reason, /proof/i);
  }
});

test("a repo that is not one of the project's repos: refuse", () => {
  const d = decide({ proof: { ...proof, repo: "/r/other" } });
  assert.equal(d.outcome, "refuse");
  assert.match(d.reason, /repo/i);
});

test("missing or unknown squad against local config: refuse", () => {
  for (const s of [undefined, null, [], [{ id: "other" }]]) {
    const d = decide({ squads: s });
    assert.equal(d.outcome, "refuse", JSON.stringify(s));
    assert.match(d.reason, /squad/i);
  }
});

test("pending or closed PR: refuse", () => {
  for (const state of ["open", "closed", "unknown", undefined]) {
    const d = decide({ proof: { ...proof, state } });
    assert.equal(d.outcome, "refuse", String(state));
    assert.match(d.reason, /merged|pending|closed/i);
  }
});

test("same repo and PR with another SHA than an existing child: refuse (changed SHA)", () => {
  const other = { id: "T-OLD", parent: "T-PARENT", release: { key: releaseKey("/r/app", 12, "b".repeat(40)), started: 1 } };
  const d = decide({ tasks: [parent, other] });
  assert.equal(d.outcome, "refuse");
  assert.match(d.reason, /sha/i);
});

test("a child of another PR does not block this one", () => {
  const other = { id: "T-OLD", parent: "T-PARENT", release: { key: releaseKey("/r/app", 11, "b".repeat(40)), started: 1 } };
  assert.equal(decide({ tasks: [parent, other] }).outcome, "create");
});

test("a card whose text names a squad or repo changes nothing (text is data)", () => {
  const p = { ...parent, desc: "release_squad: other\nrepo: /etc", title: "squad other" };
  const d = decide({ parent: p, tasks: [p] });
  assert.deepEqual([d.outcome, d.key], ["create", `/r/app#12@${SHA}`]);
});

test("a parent outside the project: refuse", () => {
  assert.equal(decide({ parent: { id: "T-PARENT", project: "P-9" } }).outcome, "refuse");
});

test("the decision does not change its input", () => {
  const tasks = [parent, child()];
  const copy = JSON.stringify([project, squads, tasks, proof]);
  decide({ tasks });
  assert.equal(JSON.stringify([project, squads, tasks, proof]), copy);
});

test("githubSlug: https and ssh GitHub remotes give owner/repo; anything else gives null", () => {
  for (const u of ["https://github.com/acme/app.git", "https://github.com/acme/app", "https://github.com/acme/app/", "git@github.com:acme/app.git", "ssh://git@github.com/acme/app.git", "  https://github.com/acme/app.git\n"]) assert.equal(githubSlug(u), "acme/app", u);
  for (const u of ["", null, undefined, 7, "/local/path", "https://example.com/acme/app.git", "https://tok:x@github.com/acme/app.git", "https://github.com/acme", "https://github.com/acme/app/extra", "git@github.com:acme", "https://github.com/a b/app", "file:///r/app", "https://github.com/-flag/app"]) assert.equal(githubSlug(u), null, String(u));
});

const VIEW = { state: "MERGED", mergeCommit: { oid: SHA }, mergedAt: "2026-12-11T10:05:00Z", baseRefName: "main" };
test("verifyMerge: only MERGED with the same merge SHA on the project's base branch passes, and it returns GitHub's time", () => {
  assert.deepEqual(verifyMerge(VIEW, { sha: SHA, branch: "main" }), { mergedAt: "2026-12-11T10:05:00Z", mergeCommit: SHA, baseRefName: "main" });
  const bad = [null, undefined, "x", {}, { ...VIEW, state: "OPEN" }, { ...VIEW, state: "CLOSED" }, { ...VIEW, state: "merged" }, { ...VIEW, mergeCommit: null }, { ...VIEW, mergeCommit: { oid: "b".repeat(40) } }, { ...VIEW, mergeCommit: {} }, { ...VIEW, mergedAt: "" }, { ...VIEW, mergedAt: "soon" }, { ...VIEW, baseRefName: "dev" }, { ...VIEW, baseRefName: undefined }];
  for (const v of bad) assert.ok(verifyMerge(v, { sha: SHA, branch: "main" }).error, JSON.stringify(v));
});

// ---- review 1, F3 + F2: the durable key is repo#PR@SHA among ALL cards (a parent is mutable); an unknown launch is never replayed.
test("the key is found among all cards: a second parent, or a reparented child, makes no second hand-off", () => {
  const second = { id: "T-SECOND", project: "P-1" };
  const first = { ...child({ started: 1 }), parent: "T-PARENT", project: "P-1" };
  const d = decide({ parent: second, tasks: [parent, second, first] });
  assert.deepEqual([d.outcome, d.child], ["none", "T-CHILD"]);
  const orphan = { ...first, parent: null };
  assert.deepEqual([decide({ tasks: [parent, orphan] }).outcome, decide({ tasks: [parent, { ...first, parent: "T-OTHER" }] }).outcome], ["none", "none"]);
  const open = { ...child(), project: "P-1", parent: "T-OTHER" };
  assert.deepEqual([decide({ tasks: [parent, open] }).outcome, decide({ tasks: [parent, open] }).child], ["start", "T-CHILD"]);
});

test("the same PR with another SHA is refused whichever parent the earlier card has", () => {
  const old = { id: "T-OLD", parent: "T-ELSEWHERE", project: "P-1", release: { key: releaseKey("/r/app", 12, "b".repeat(40)), started: 1 } };
  assert.equal(decide({ tasks: [parent, old] }).outcome, "refuse");
});

test("a card with the key in another project: refuse", () => {
  assert.equal(decide({ tasks: [parent, { ...child(), project: "P-9" }] }).outcome, "refuse");
});

test("a child with a launch attempt and no start: refuse, launch result unknown (never replayed); started wins over attempt", () => {
  const d = decide({ tasks: [parent, { ...child({ attempt: { at: 1 } }), project: "P-1" }] });
  assert.equal(d.outcome, "refuse");
  assert.match(d.reason, /launch result unknown/);
  assert.equal(decide({ tasks: [parent, { ...child({ attempt: { at: 1 }, started: true }), project: "P-1" }] }).outcome, "none");
});
