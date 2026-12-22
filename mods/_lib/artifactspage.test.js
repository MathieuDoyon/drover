// Artifacts page (T-MXTPAUGDZB4): the tree model, the filter, Show more, names and path safety. Pure: no host, no disk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, buildPage, safeRel, absPath, timeText, sizeText, countText, readerHead, SHOW_FILES, SHOW_FILES_FILTER, SHOW_SECTIONS, MAX_READ } from "./artifactspage.js";

const NOW = new Date(2026, 11, 19, 20, 0, 0).getTime();
const at = (mo, d, h = 12, m = 0) => new Date(2026, mo - 1, d, h, m).getTime();
const f = (rel, mtime = at(12, 19, 19, 53), size = 1900) => ({ rel, size, mtime });
const NAMES = [{ id: "P-HERD", name: "drover-herdr" }, { id: "P-PAIR", name: "Pairstone" }];
const page = (files, o = {}) => buildPage(buildIndex(files), { projects: NAMES, now: NOW, ...o });
const rowsOf = (p, kind) => p.rows.filter((r) => r.kind === kind);
const projectsOf = (p) => rowsOf(p, "group").filter((g) => g.level === 1).map((g) => g.name);

test("names: a known id shows the project name, _free is 'No project' tagged _free, an unknown id is 'Unknown project' tagged with it", () => {
  const p = page([f("P-HERD/a.md"), f("_free/b.md"), f("P-GONE/c.md"), f("P-PAIR/d.md")], { open: { "P-HERD": false } });
  const groups = rowsOf(p, "group").filter((r) => r.level === 1);
  assert.deepEqual(groups.map((g) => g.name).sort(), ["No project", "Pairstone", "Unknown project", "drover-herdr"]);
  const byName = Object.fromEntries(groups.map((g) => [g.name, g]));
  assert.equal(byName["No project"].tag, "_free");
  assert.equal(byName["Unknown project"].tag, "P-GONE");
  assert.equal(byName["drover-herdr"].tag, null);
  assert.ok(byName["Unknown project"].sub.startsWith("P-GONE · "), byName["Unknown project"].sub);
});

test("header: 'N Markdown files · P projects + O other' counts known projects apart from _free and unknown ids; thousands get a comma", () => {
  const many = Array.from({ length: 2041 }, (_, i) => f(`P-HERD/x/${i}.md`));
  const p = page([...many, f("P-PAIR/a.md"), f("_free/b.md"), f("P-GONE/c.md"), f("P-GONE2/d.md"), f("P-GONE2/e.md")]);
  assert.equal(p.header, "2,046 Markdown files · 2 projects + 3 other");
  assert.equal(page([f("P-HERD/a.md")]).header, "1 Markdown file · 1 project");
  assert.equal(page([]).header, "0 Markdown files");
  assert.equal(countText(1135), "1,135");
});

test("only .md files count; empty folders (no file) never show; non-md and hidden-name entries are ignored", () => {
  const p = page([f("P-HERD/a.md"), f("P-HERD/notes.txt"), f("P-HERD/sub/pic.png"), f("P-HERD/.hidden/x.md"), f("P-HERD/b.MD"), f("P-HERD/")]);
  assert.equal(p.header, "2 Markdown files · 1 project");
});

test("project > subfolder; top-level lane-*.md is 'Lane logs', other top-level files are 'Loose files'; every group is newest first", () => {
  const p = page([
    f("P-HERD/ui-v2/plan.md", at(12, 19, 19, 53)), f("P-HERD/ui-v2/old.md", at(12, 19, 17, 4)),
    f("P-HERD/lane-T-1.md", at(12, 19, 19, 40)), f("P-HERD/lane-T-2.md", at(12, 18, 9, 0)),
    f("P-HERD/notes.md", at(12, 11, 8, 0)), f("P-HERD/scout/s.md", at(12, 19, 19, 42)),
    f("P-HERD/ui-v2/lane-inner.md", at(12, 19, 10, 0)),
  ], { open: { "P-HERD": true, "P-HERD/ui-v2/": true, "P-HERD#lane": true, "P-HERD#loose": true, "P-HERD/scout/": true } });
  const names = p.rows.filter((r) => r.kind !== "more").map((r) => `${r.level}:${r.name}`);
  assert.deepEqual(names, ["1:drover-herdr", "2:ui-v2/", "3:plan.md", "3:old.md", "3:lane-inner.md", "2:scout/", "3:s.md", "2:Lane logs", "3:lane-T-1.md", "3:lane-T-2.md", "2:Loose files", "3:notes.md"]);
  const lane = p.rows.find((r) => r.name === "Lane logs"), loose = p.rows.find((r) => r.name === "Loose files");
  assert.equal(lane.tag, "lane-*.md"); assert.equal(loose.tag, "top level");
  assert.equal(p.rows.find((r) => r.name === "ui-v2/").sub, "3 files");
});

test("projects are newest first by their newest file; 'name' order sorts A to Z", () => {
  const files = [f("P-PAIR/a.md", at(12, 19, 18, 19)), f("P-HERD/b.md", at(12, 19, 19, 53)), f("_free/c.md", at(12, 11, 9, 0))];
  assert.deepEqual(projectsOf(page(files)), ["drover-herdr", "Pairstone", "No project"]);
  assert.deepEqual(projectsOf(page(files, { order: "name" })), ["drover-herdr", "No project", "Pairstone"]);
});

test("folded groups render no child rows; only the newest project and its two newest folders start open", () => {
  const files = [];
  for (const proj of ["P-HERD", "P-PAIR"]) for (const dir of ["a", "b", "c"]) for (let i = 0; i < 4; i++) files.push(f(`${proj}/${dir}/${i}.md`, at(12, 19, 19, 0) - (proj === "P-PAIR" ? 1e6 : 0) - ({ a: 0, b: 1, c: 2 })[dir] * 6e4 - i * 1e3));
  const p = page(files);
  assert.deepEqual(rowsOf(p, "group").map((g) => `${g.level}${g.open ? "+" : "-"}${g.name}`), ["1+drover-herdr", "2+a/", "2+b/", "2-c/", "1-Pairstone"]);
  assert.ok(!p.rows.some((r) => r.kind === "file" && r.rel.startsWith("P-PAIR/")), "a folded project shows no files");
  assert.equal(rowsOf(p, "file").length, 6, "3 + 3 newest of the two open folders");
});

test("a toggled group follows `open`; a group shown open can be folded", () => {
  const files = [f("P-HERD/a/1.md"), f("P-PAIR/a/1.md", at(12, 1))];
  assert.equal(rowsOf(page(files, { open: { "P-PAIR": true } }), "file").length, 1);
  assert.equal(rowsOf(page(files, { open: { "P-PAIR": true, "P-PAIR/a/": true } }), "file").length, 2);
  assert.equal(rowsOf(page(files, { open: { "P-HERD": false } }), "file").length, 0);
});

test("Show more: 3 newest files, then 'Show N more'; opening it shows all; more folders after the section cap", () => {
  const files = Array.from({ length: 17 }, (_, i) => f(`P-HERD/scout/${i}.md`, at(12, 19, 10, 0) + i * 6e4));
  const p = page(files, { open: { "P-HERD": true, "P-HERD/scout/": true } });
  assert.equal(SHOW_FILES, 3);
  assert.deepEqual(rowsOf(p, "file").map((r) => r.name), ["16.md", "15.md", "14.md"]);
  const more = rowsOf(p, "more");
  assert.deepEqual(more.map((m) => [m.name, m.level, m.key]), [["Show 14 more", 3, "P-HERD/scout/"]]);
  assert.equal(rowsOf(page(files, { open: { "P-HERD": true, "P-HERD/scout/": true }, more: { "P-HERD/scout/": true } }), "file").length, 17);
  const dirs = Array.from({ length: SHOW_SECTIONS + 3 }, (_, i) => f(`P-HERD/d${i}/x.md`, at(12, 19, 10, 0) - i * 6e4));
  const q = page(dirs, { open: { "P-HERD": true } });
  assert.equal(rowsOf(q, "group").filter((g) => g.level === 2).length, SHOW_SECTIONS);
  assert.deepEqual(rowsOf(q, "more").map((m) => [m.name, m.level, m.key]), [["Show 3 more folders", 2, "P-HERD#sections"]]);
});

test("filter: matches name, folder or card id (case-insensitive); groups open, flat, with counts; 0-match groups vanish", () => {
  const files = [
    f("P-HERD/scout/T-MXTOTZ35B7P-review.md"), f("P-HERD/ui-v2/plan.md"), f("P-HERD/ui-v2/design-review-t3th.md"),
    f("P-PAIR/T-X-pr241/review.md"), f("P-PAIR/other/zzz.md"), f("_free/nothing.md"),
  ];
  const p = page(files, { query: "REVIEW" });
  assert.equal(p.countLine, "3 matches");
  assert.deepEqual(rowsOf(p, "group").map((g) => [g.name, g.sub, g.open]), [["drover-herdr", "2 files", true], ["Pairstone", "1 file", true]]);
  const hit = p.rows.find((r) => r.name === "T-MXTOTZ35B7P-review.md");
  assert.deepEqual([hit.pre, hit.hit, hit.post, hit.where], ["T-MXTOTZ35B7P-", "review", ".md", "scout/"]);
  assert.equal(page(files, { query: "t-x-pr241" }).countLine, "1 match");
  assert.equal(page(files, { query: "ui-v2" }).countLine, "2 matches", "a folder name matches");
  assert.equal(page(files, { query: "Pairstone" }).countLine, "2 matches", "the project's name matches");
});

test("filter: files per group cap at 5 with 'Show N more'; no match shows an empty note", () => {
  const files = Array.from({ length: 9 }, (_, i) => f(`P-HERD/s/review-${i}.md`, at(12, 19, 10, i)));
  const p = page(files, { query: "review" });
  assert.equal(SHOW_FILES_FILTER, 5);
  assert.equal(rowsOf(p, "file").length, 5);
  assert.deepEqual(rowsOf(p, "more").map((m) => m.name), ["Show 4 more"]);
  const none = page(files, { query: "qqqq" });
  assert.equal(none.rows.length, 0); assert.equal(none.empty, "no-match"); assert.equal(none.countLine, "0 matches");
  assert.equal(page([]).empty, "none");
});

test("filter: the selected file stays pinned on top, dimmed, 'selected · folder/', and the reader says it is hidden by the filter", () => {
  const files = [f("P-HERD/ui-v2/plan.md"), f("P-HERD/scout/review.md")];
  const p = page(files, { query: "review", selected: "P-HERD/ui-v2/plan.md" });
  assert.equal(p.hiddenByFilter, true);
  assert.deepEqual([p.rows[0].kind, p.rows[0].name, p.rows[0].where, p.rows[0].dim, p.rows[0].selected, p.rows[0].level], ["file", "plan.md", "selected · ui-v2/", true, true, 1]);
  assert.equal(rowsOf(p, "file").filter((r) => r.rel === "P-HERD/ui-v2/plan.md").length, 1, "never twice");
  const m = page(files, { query: "plan", selected: "P-HERD/ui-v2/plan.md" });
  assert.equal(m.hiddenByFilter, false);
  assert.equal(m.rows[0].kind, "group", "a selected file that matches is not pinned");
  assert.equal(m.rows.find((r) => r.kind === "file").selected, true);
  assert.equal(page(files, { selected: "P-HERD/ui-v2/plan.md" }).hiddenByFilter, false, "no filter, nothing hidden");
  assert.equal(page(files, { query: "review", selected: "P-HERD/gone.md" }).rows[0].kind, "group", "a selected file no longer on disk is not pinned");
});

test("the project chip narrows the tree to one project; the count line follows the order", () => {
  const files = [f("P-HERD/a.md"), f("P-PAIR/b.md")];
  const p = page(files, { only: "P-PAIR" });
  assert.deepEqual(projectsOf(p), ["Pairstone"]);
  assert.equal(p.projectLabel, "Pairstone ▾");
  assert.equal(page(files).projectLabel, "All projects ▾");
  assert.deepEqual([page(files).orderLabel, page(files).countLine, page(files, { order: "name" }).orderLabel, page(files, { order: "name" }).countLine], ["Newest first ▾", "newest first", "Name A–Z ▾", "A–Z"]);
  assert.deepEqual(page(files).projectIds, ["P-HERD", "P-PAIR"]);
});

test("projectOptions lists every scanned project once in tree order with its friendly display name and tag", () => {
  const files = [f("P-PAIR/a.md", at(12, 19, 18, 19)), f("P-HERD/b.md", at(12, 19, 19, 53)), f("_free/c.md", at(12, 11, 9, 0)), f("P-GONE/d.md", at(12, 10, 8, 0))];
  assert.deepEqual(page(files).projectOptions, [
    { id: "P-HERD", name: "drover-herdr", tag: null },
    { id: "P-PAIR", name: "Pairstone", tag: null },
    { id: "_free", name: "No project", tag: "_free" },
    { id: "P-GONE", name: "Unknown project", tag: "P-GONE" },
  ]);
  assert.deepEqual(page(files, { order: "name" }).projectOptions.map((p) => p.id), ["P-HERD", "_free", "P-PAIR", "P-GONE"]);
  assert.deepEqual(page(files, { query: "a", only: "P-PAIR" }).projectOptions.map((p) => p.id), ["P-HERD", "P-PAIR", "_free", "P-GONE"], "filtering never removes choices from the project menu");
});

test("meta: today shows HH:MM, this year 'Mon D', another year with the year; sizes in B and KB", () => {
  assert.equal(timeText(at(12, 19, 9, 5), NOW), "09:05");
  assert.equal(timeText(at(12, 11), NOW), "Dec 11");
  assert.equal(timeText(new Date(2025, 10, 28).getTime(), NOW), "Nov 28, 2025");
  assert.equal(sizeText(512), "512 B"); assert.equal(sizeText(1945), "1.9 KB"); assert.equal(sizeText(3 * 1048576), "3.0 MB");
  const h = readerHead(buildIndex([f("P-HERD/ui-v2/plan.md", at(12, 19, 19, 53), 1945)]).byRel.get("P-HERD/ui-v2/plan.md"), NAMES, NOW);
  assert.deepEqual([h.crumbs, h.when, h.size], [["drover-herdr", "ui-v2", "plan.md"], "today 19:53", "1.9 KB"]);
  assert.deepEqual(readerHead(buildIndex([f("_free/x.md", at(12, 18, 8, 0))]).byRel.get("_free/x.md"), NAMES, NOW).crumbs, ["No project", "x.md"]);
  assert.equal(readerHead(buildIndex([f("P-GONE/x.md", at(12, 18, 8, 0))]).byRel.get("P-GONE/x.md"), NAMES, NOW).when, "yesterday 08:00");
});

test("path safety: safeRel refuses traversal, absolute, empty segments, backslashes and control characters; absPath stays under the root", () => {
  for (const bad of ["", "/etc/passwd.md", "../x.md", "P/../../x.md", "P//x.md", "P/./x.md", "P\\x.md", "P/x\u0000.md", "P/x\n.md", "P/x.txt", ".md", 7, null, "P/"]) assert.equal(safeRel(bad), null, JSON.stringify(bad));
  assert.equal(safeRel("P-HERD/ui-v2/plan.md"), "P-HERD/ui-v2/plan.md");
  assert.equal(safeRel("P-HERD/résumé ünï.md"), "P-HERD/résumé ünï.md");
  assert.equal(absPath("/home/u/.config/drover-herdr/work", "P-HERD/a.md"), "/home/u/.config/drover-herdr/work/P-HERD/a.md");
  assert.equal(absPath("/w/", "P/a.md"), "/w/P/a.md");
  assert.equal(absPath("/w", "../a.md"), null);
  assert.equal(absPath("relative", "P/a.md"), null);
  assert.equal(buildIndex([f("../evil.md"), f("/abs.md"), f("P/../../x.md"), f("P-HERD/ok.md")]).files.length, 1, "unsafe scan entries never enter the tree");
});

test("the reader's read is capped", () => { assert.equal(MAX_READ, 262144); });

test("2,050 files: the index and a filtered and an unfiltered page build fast and a folded page is small", () => {
  const files = [];
  for (let i = 0; i < 2050; i++) files.push(f(`P-${i % 7}/dir-${i % 41}/file-${i}.md`, at(12, 1) + i * 1000, 1000 + i));
  const t0 = performance.now();
  const idx = buildIndex(files);
  const folded = buildPage(idx, { projects: NAMES, now: NOW });
  const filtered = buildPage(idx, { projects: NAMES, now: NOW, query: "file-1" });
  const all = buildPage(idx, { projects: NAMES, now: NOW, open: Object.fromEntries(idx.files.flatMap((x) => [[x.project, true], [`${x.project}/${x.folder}/`, true]])) });
  const ms = performance.now() - t0;
  assert.ok(ms < 400, `${ms} ms`);
  assert.ok(folded.rows.length < 60, `${folded.rows.length} rows when folded`);
  assert.ok(filtered.rows.length < 400 && filtered.rows.length > 0);
  assert.ok(all.rows.length < 1000);
  assert.equal(folded.header, "2,050 Markdown files · 0 projects + 7 other");
});
