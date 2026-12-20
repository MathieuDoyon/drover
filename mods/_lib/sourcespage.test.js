// FP5 Sources page (T-MXTPTGIHA1S): the GitHub | Jira switch with counts, the kept choice, the table rows, the header text. Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isMulti, buildSourcesPage, TABS, KEY, STACK, childOf, tabOf, tabLabel, issueText, labelsText, refreshedText, rowOf, EMPTY_TEXT } from "./sourcespage.js";

test("tabs: GitHub · N then Jira · M in the artboard's order; the chosen one is on", () => {
  const p = buildSourcesPage({ tab: "github", github: 23, jira: 11 });
  assert.deepEqual(p.tabs.map((t) => [t.id, t.text, t.on]), [["github", "GitHub · 23", true], ["jira", "Jira · 11", false]]);
  assert.deepEqual(buildSourcesPage({ tab: "jira", github: 0, jira: 4 }).tabs.map((t) => [t.text, t.on]), [["GitHub · 0", false], ["Jira · 4", true]]);
  assert.deepEqual(TABS, ["github", "jira"]);
  assert.equal(tabLabel("jira", 11), "Jira · 11");
});

test("the last choice is kept: a saved id wins, anything else falls back to GitHub", () => {
  assert.equal(tabOf("jira"), "jira");
  assert.equal(tabOf("github"), "github");
  for (const bad of [undefined, null, "", "Jira", 3, {}]) assert.equal(tabOf(bad), "github");
  assert.equal(buildSourcesPage({ tab: "zzz", github: 1, jira: 1 }).tab, "github");
  assert.equal(KEY, "drover.sources.tab");
});

test("each tab is one child of the sources stack", () => {
  assert.equal(STACK, "sources-body");
  assert.equal(childOf("github"), "sources-github");
  assert.equal(childOf("jira"), "sources-jira");
  assert.equal(childOf("nope"), "sources-github");
});

test("issue column: #N for GitHub, the key for Jira", () => {
  assert.equal(issueText("github", { key: "o/r#171" }), "#171");
  assert.equal(issueText("jira", { key: "DR-12" }), "DR-12");
  assert.equal(issueText("github", { key: "weird" }), "weird");
});

test("labels column: the labels joined by a comma; Jira shows the type and status", () => {
  assert.equal(labelsText("github", { labels: ["epic", "ui"] }), "epic, ui");
  assert.equal(labelsText("github", { labels: [] }), "");
  assert.equal(labelsText("jira", { type: "Task", status: "In Progress" }), "Task, In Progress");
  assert.equal(labelsText("jira", { type: null, status: "To Do" }), "To Do");
});

test("header text: Refreshed N min ago, never loaded, loading", () => {
  const now = 1_000_000_000;
  assert.equal(refreshedText({ at: now - 2 * 60000, now }), "Refreshed 2 min ago");
  assert.equal(refreshedText({ at: now - 20000, now }), "Refreshed just now");
  assert.equal(refreshedText({ at: now - 3 * 3600000, now }), "Refreshed 3 h ago");
  assert.equal(refreshedText({ at: now - 2 * 86400000, now }), "Refreshed 2 d ago");
  assert.equal(refreshedText({ at: null, now }), "Never refreshed");
  assert.equal(refreshedText({ at: now, loading: true, now }), "Loading…");
  assert.match(refreshedText({ at: now - 60000, partial: true, now }), /partial/);
});

test("row: issue, title, labels, age, and the board state (linked card or add)", () => {
  const now = 1_000_000_000;
  const item = { id: "u1", key: "o/r#171", title: "T", labels: ["epic"], updated: now - 5 * 86400000, url: "u" };
  assert.deepEqual(rowOf("github", item, { id: "T-1" }, now), { id: "u1", issue: "#171", title: "T", labels: "epic", updated: "5d", linked: "T-1", url: "u" });
  assert.equal(rowOf("github", item, null, now).linked, null);
  assert.deepEqual(["today", "yesterday", "2d"].map((_, i) => rowOf("github", { ...item, updated: now - [3600000, 86400000, 2 * 86400000][i] }, null, now).updated), ["today", "yesterday", "2d"]);
});

test("empty states per tab are plain sentences", () => {
  assert.match(EMPTY_TEXT.github, /GitHub/);
  assert.match(EMPTY_TEXT.jira, /Jira/);
});

test("several repositories: the issue column keeps the owner/repo so #171 of two repos stay apart", () => {
  const a = { key: "o/alpha#171", repo: "o/alpha" }, b = { key: "o/beta#171", repo: "o/beta" };
  assert.equal(isMulti("github", [a, b]), true);
  assert.equal(isMulti("github", [a, { ...a, key: "o/alpha#2" }]), false);
  assert.equal(isMulti("jira", [a, b]), false);
  assert.equal(issueText("github", a, true), "o/alpha#171");
  assert.equal(issueText("github", a, false), "#171");
  assert.equal(rowOf("github", { ...a, id: "x", title: "t", labels: [], updated: null }, null, 0, true).issue, "o/alpha#171");
});
