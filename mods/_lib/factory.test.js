import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { parseUrl, parseFactory, LIMITS } from "./factory.js";

// Secret-shaped fixtures are built from parts so this file never trips the public-sync leak scan.
const GHP = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
const ANT = "sk-" + "ant-" + "api03-abcdefghijklmnop";

// ---- URL parser (scope 4.6, R2, D9)

const ok = (u) => { const r = parseUrl(u); assert.equal(r.ok, true, `${u}: ${JSON.stringify(r)}`); return r; };
const refused = (u) => { const r = parseUrl(u); assert.equal(r.ok, false, `${u} should be refused`); assert.equal(typeof r.error, "string"); assert.equal(typeof r.message, "string"); return r; };

test("url: github tree with a folder", () => {
  const r = ok("https://github.com/acme/factory/tree/main/packs/team");
  assert.equal(r.host, "github.com");
  assert.equal(r.repo, "acme/factory");
  assert.equal(r.branch, "main");
  assert.equal(r.folder, "packs/team");
});

test("url: gitlab -/tree with subgroups", () => {
  const r = ok("https://gitlab.com/acme/tools/factory/-/tree/main/packs");
  assert.equal(r.host, "gitlab.com");
  assert.equal(r.repo, "acme/tools/factory");
  assert.equal(r.branch, "main");
  assert.equal(r.folder, "packs");
});

test("url: a branch with no folder is not ambiguous", () => {
  const r = ok("https://github.com/acme/factory/tree/main");
  assert.deepEqual([r.branch, r.folder, !!r.ambiguous], ["main", "", false]);
});

test("url: repo root means the default branch, root folder, and says so", () => {
  for (const u of ["https://github.com/acme/factory", "https://github.com/acme/factory/", "https://gitlab.com/acme/tools/factory"]) {
    const r = ok(u);
    assert.equal(r.defaultBranch, true, u);
    assert.equal(r.branch, null);
    assert.equal(r.folder, "");
    assert.equal(!!r.ambiguous, false);
  }
  assert.equal(ok("https://github.com/acme/factory").repo, "acme/factory");
});

test("url: a branch with slashes is ambiguous and lists every split, never one guess", () => {
  const r = ok("https://github.com/acme/factory/tree/feature/x/packs");
  assert.equal(r.ambiguous, true);
  assert.deepEqual(r.candidates.map((c) => [c.repo, c.branch, c.folder]), [
    ["acme/factory", "feature", "x/packs"],
    ["acme/factory", "feature/x", "packs"],
    ["acme/factory", "feature/x/packs", ""],
  ]);
});

test("url: the plain table row also lists its candidates, so the check can verify them", () => {
  const r = ok("https://github.com/acme/factory/tree/main/packs/team");
  assert.equal(r.ambiguous, true);
  assert.ok(r.candidates.some((c) => c.branch === "main" && c.folder === "packs/team"));
});

test("url: gitlab -/tree keeps the repo fixed, only the branch split is open", () => {
  const r = ok("https://gitlab.com/acme/tools/factory/-/tree/rel/1.0/packs");
  assert.equal(r.ambiguous, true);
  assert.ok(r.candidates.every((c) => c.repo === "acme/tools/factory"));
  assert.equal(r.candidates.length, 3);
});

test("url: a gitlab /tree/ without -/ makes the subgroup ambiguous too", () => {
  const r = ok("https://gitlab.com/acme/tools/tree/main/x");
  assert.equal(r.ambiguous, true);
  assert.deepEqual(r.candidates.map((c) => c.repo).filter((v, i, a) => a.indexOf(v) === i), ["acme/tools"]);
  const r2 = ok("https://gitlab.com/a/tree/tree/tree/main");
  assert.ok(new Set(r2.candidates.map((c) => c.repo)).size > 1, "two readings of the repo");
});

test("url: every refusal in the table is safe and never echoes the input", () => {
  const cases = [
    "", "   ", "not a url", "github.com/acme/factory",
    "http://github.com/acme/factory", "file:///etc/passwd", "ssh://git@github.com/acme/factory", "git://github.com/acme/factory",
    "ext::sh -c id", "ftp://github.com/acme/factory", "git@github.com:acme/factory.git",
    "https://github.com/acme/factory?ref=x", "https://github.com/acme/factory#frag", "https://github.com/acme/factory/tree/main?x=1",
    `https://user:${GHP}@github.com/acme/factory`, "https://user@github.com/acme/factory", `https://${ANT}@github.com/acme/factory`,
    "https://github.com:8443/acme/factory", "https://github.com:443/acme/factory", "https://github.com:/acme/factory",
    "https://127.0.0.1/acme/factory", "https://[::1]/acme/factory", "https://0x7f.1/acme/factory", "https://2130706433/acme/factory", "https://169.254.169.254/a/b",
    "https://example.com/acme/factory", "https://www.github.com/acme/factory", "https://github.com.evil.com/acme/factory",
    "https://evilgithub.com/acme/factory", "https://github.com./acme/factory", "https://gitlab.com.evil.io/a/b", "https://githu%62.com/a/b",
    "https://github.com/acme/factory/tree/main/../x", "https://github.com/acme/factory/tree/main/./x", "https://github.com/acme/factory/tree/../x",
    "https://github.com/acme/factory/tree/main/%2e%2e/x", "https://github.com/acme/factory/tree/ma%2Fin/x", "https://github.com/acme/factory/tree/main/a%5Cb",
    "https://github.com/acme/factory/tree/main/a\\b", "https://github.com/acme/factory/tree/main//x", "https://github.com//acme/factory",
    "https://github.com/acme", "https://github.com/", "https://github.com", "https://github.com/acme/factory/tree",
    "https://github.com/acme/factory/blob/main/x.md", "https://github.com/acme/factory/tree/-evil/x", "https://github.com/acme/factory/tree/main/.git/x",
    "https://github.com/acme/factory/tree/main/a b", "https://github.com/acme/factory\n", "https://github.com/acme/fac\u0000tory", "https://github.com/acme/factory/tree/main/\u0007",
    "https://gitlab.com/acme/-/tree/main", "https://gitlab.com/-/tree/main",
    "https://github.com/acme/factory/tree/main/x%00", "javascript:alert(1)", "HTTP://github.com/a/b",
  ];
  for (const u of cases) {
    const r = parseUrl(u);
    assert.equal(r.ok, false, `should refuse: ${JSON.stringify(u)} -> ${JSON.stringify(r)}`);
    const text = JSON.stringify(r);
    assert.ok(!text.includes(GHP) && !text.includes(ANT), "a credential was echoed");
    if (u.trim().length > 3) assert.ok(!text.includes(u.trim()), `the input was echoed: ${u}`);
  }
});

test("url: not a string is refused", () => {
  for (const v of [undefined, null, 5, {}, []]) assert.equal(parseUrl(v).ok, false);
});

test("url: an uppercase scheme or host is not an alternate route", () => {
  assert.equal(parseUrl("https://GitHub.com/acme/factory").ok, true);
  assert.equal(parseUrl("https://github.com/acme/factory").host, "github.com");
});

test("url: the module is pure (no fs, exec, network or crypto import)", () => {
  const src = fs.readFileSync(new URL("./factory.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\s+["']node:|require\(|\bfetch\(|XMLHttpRequest|\bimport\(/);
});

// ---- factory parser (scope 4.1 to 4.5, R6, R7)

const FM = (lines, body = "") => `---\n${lines.join("\n")}\n---\n${body}`;
const factoryMd = (extra = []) => FM(["schema_version: 1", "name: Starter herd", "description: Test", ...extra]);
const agentMd = (id, o = {}, body = `Soul of ${id}\n`) => FM([
  "schema_version: 1", `id: ${id}`, `name: ${o.name ?? id.toUpperCase()}`, `role: ${o.role ?? "Does work"}`,
  `command: ${o.command ?? "claude --model claude-sonnet-5-5"}`, `version: ${o.version ?? 1}`, ...(o.soul ? [`soul: ${o.soul}`] : []), ...(o.extra ?? []),
], o.soul ? "" : body);
const squadMd = (id, leader, members = [], o = {}) => FM([
  "schema_version: 1", `id: ${id}`, `name: ${o.name ?? id}`, `leader: ${leader}`, `version: 1`,
  "members:", ...members.flatMap(([a, r]) => [`  - agent: ${a}`, `    role: "${r}"`]), ...(o.extra ?? []),
], o.body ?? "A squad.\n");
const tree = (o = {}) => ({
  "factory.md": factoryMd(),
  "agents/trail-boss.md": agentMd("trail-boss"),
  "agents/wrangler.md": agentMd("wrangler"),
  "agents/wrangler-2.md": agentMd("wrangler-2", { soul: "wrangler", command: "codex --no-daemon" }),
  "agents/_herd.md": "Shared rules.\n",
  "squads/drive.md": squadMd("drive", "trail-boss", [["wrangler", "Wrangler"], ["wrangler-2", "Second hand"]]),
  "README.md": "ignored",
  "agents/notes.txt": "ignored",
  ...o,
});
const bad = (files, pattern) => {
  const r = parseFactory(files);
  assert.equal(r.ok, false, `should refuse: ${pattern}`);
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  const text = r.errors.map((e) => e.message).join("\n");
  if (pattern) assert.match(text, pattern);
  assert.equal(r.agents, undefined, "no partial plan on error");
  return r;
};

test("parse: a valid tree gives agents, squads, souls, count and the ignored files", () => {
  const r = parseFactory(tree());
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.factory, { name: "Starter herd", description: "Test" });
  assert.deepEqual(r.agents.map((a) => a.id), ["trail-boss", "wrangler", "wrangler-2"]);
  const w2 = r.agents.find((a) => a.id === "wrangler-2");
  assert.deepEqual([w2.name, w2.command, w2.soul, w2.version, w2.role, w2.instructions], ["WRANGLER-2", "codex --no-daemon", "wrangler", 1, "Does work", ""]);
  assert.equal(r.agents.find((a) => a.id === "wrangler").soul, "wrangler");
  assert.deepEqual(r.squads, [{ id: "drive", name: "drive", leader: "trail-boss", version: 1, description: "A squad.\n", members: [{ agent: "wrangler", role: "Wrangler" }, { agent: "wrangler-2", role: "Second hand" }] }]);
  assert.deepEqual(r.souls, { "trail-boss": "Soul of trail-boss\n", wrangler: "Soul of wrangler\n", _herd: "Shared rules.\n" });
  assert.deepEqual(r.count, { agents: 3, squads: 1 });
  assert.deepEqual(r.ignored, ["README.md", "agents/notes.txt"]);
});

test("parse: an agent with an empty body and no soul has no soul", () => {
  const r = parseFactory(tree({ "agents/claude.md": agentMd("claude", {}, "") }));
  assert.equal(r.ok, true);
  assert.equal("soul" in r.agents.find((a) => a.id === "claude"), false);
  assert.equal("claude" in r.souls, false);
});

test("parse: quoted values, CRLF, comments and blank lines", () => {
  const md = "---\r\n# a comment\r\nschema_version: 1\r\n\r\nid: q\r\nname: 'It''s Q'\r\nrole: \"Says \\\"hi\\\"\"\r\ncommand: claude --x 'y'\r\nversion: 2\r\n---\r\nbody\r\n";
  const r = parseFactory(tree({ "agents/q.md": md }));
  assert.equal(r.ok, true, JSON.stringify(r));
  const q = r.agents.find((a) => a.id === "q");
  assert.deepEqual([q.name, q.role, q.command, q.version], ["It's Q", 'Says "hi"', "claude --x 'y'", 2]);
  assert.equal(r.souls.q, "body\n");
});

test("parse: a markdown body is inert text, kept verbatim", () => {
  const body = "<script>alert(1)</script>\n![x](http://evil/x.png)\n{{ template }} ${env}\n---\nmore\n";
  const r = parseFactory(tree({ "agents/h.md": agentMd("h", {}, body) }));
  assert.equal(r.ok, true);
  assert.equal(r.souls.h, body);
});

test("parse: every 4.5 refusal names the key or rule and blocks the whole plan", () => {
  const A = (lines) => FM(["schema_version: 1", "id: x", "name: X", "role: r", "command: claude", "version: 1", ...lines], "b\n");
  const t = (md) => tree({ "agents/x.md": md });
  bad(t(A(["anchor: &a 1"])), /anchor/i);
  bad(t(A(["name2: &a x"])), /anchor/i);
  bad(t(A(["alias: *a"])), /alias/i);
  bad(t(A(["tagged: !!str 1"])), /tag/i);
  bad(t(A(["<<: x"])), /merge/i);
  bad(t(A(["flow: {a: 1}"])), /flow/i);
  bad(t(A(["flow: [a, b]"])), /flow/i);
  bad(t(A(["block: |"])), /block scalar/i);
  bad(t(A(["block: >"])), /block scalar/i);
  bad(t(A(["version: 2"])), /duplicate key.*version/i);
  bad(t(A(["mystery: 1"])), /unknown key.*mystery/i);
  bad(t(A(["tab:\tx"])), /control/i);
  bad(t(A(["ctl: a\u0007b"])), /control/i);
  bad(t(`---\nschema_version: 1\nid: x\nname: X\nrole: r\ncommand: claude\nversion: 1\n...\n---\nname: y\n---\nb`), /document/i);
  bad(t(A(["note: a # comment"])), /comment/i);
  bad(t(A(["bad: a: b"])), /colon|mapping/i);
  bad(t("no front matter\n"), /front matter/i);
  bad(t("---\nschema_version: 1\nid: x\n"), /front matter/i);
  bad(t(A([]).replace("schema_version: 1", "schema_version: 2")), /schema_version/i);
  bad(t(A([]).replace("schema_version: 1", "schema_version: one")), /schema_version/i);
  bad(t(A([]).replace("version: 1\n", "version: abc\n")), /version/i);
  bad(t(A([]).replace("id: x\n", "")), /missing.*id/i);
});

test("parse: unknown keys of factory.md and squads are named too; model and instructions are not fields (D12)", () => {
  bad(tree({ "factory.md": factoryMd(["owner: me"]) }), /unknown key.*owner/i);
  bad(tree({ "squads/drive.md": squadMd("drive", "trail-boss", [["wrangler", "W"]], { extra: ["color: red"] }) }), /unknown key.*color/i);
  bad(tree({ "agents/m.md": agentMd("m", { extra: ["model: opus"] }) }), /unknown key.*model/i);
  bad(tree({ "agents/m.md": agentMd("m", { extra: ["instructions: do it"] }) }), /unknown key.*instructions/i);
});

test("parse: schema_version and name are required in factory.md", () => {
  bad({ ...tree(), "factory.md": FM(["schema_version: 1"]) }, /name/i);
  bad({ ...tree(), "factory.md": FM(["name: n"]) }, /schema_version/i);
  const t = tree(); delete t["factory.md"];
  bad(t, /factory\.md/i);
});

test("parse: flow list members and unsupported nesting are refused", () => {
  bad(tree({ "squads/drive.md": FM(["schema_version: 1", "id: drive", "name: d", "leader: trail-boss", "version: 1", "members: [a, b]"]) }), /flow/i);
  bad(tree({ "squads/drive.md": FM(["schema_version: 1", "id: drive", "name: d", "leader: trail-boss", "version: 1", "members:", "  - agent: wrangler", "    role: r", "    deep:", "      - x"]) }), /nest|unknown key.*deep/i);
  bad(tree({ "squads/drive.md": FM(["schema_version: 1", "id: drive", "name: d", "leader: trail-boss", "version: 1", "members:", "  - agent: wrangler", "    role: r", "    extra: x"]) }), /unknown key.*extra/i);
  bad(tree({ "squads/drive.md": FM(["schema_version: 1", "id: drive", "name: d", "leader: trail-boss", "version: 1", "members:", "  - wrangler"]) }), /member/i);
});

test("parse: deep nesting (depth 33) is refused with a depth message", () => {
  const lines = ["schema_version: 1", "id: x", "name: X", "role: r", "command: claude", "version: 1", "n:"];
  for (let i = 1; i <= 40; i++) lines.push(`${"  ".repeat(i)}k${i}:`);
  bad(tree({ "agents/x.md": FM(lines) }), /deeper than 32/i);
  // depth 32 is within the cap of the pre-scan: refused only as an unknown/unsupported key, not as depth
  const ok32 = ["schema_version: 1", "id: x", "name: X", "role: r", "command: claude", "version: 1", "n:"];
  for (let i = 1; i <= 31; i++) ok32.push(`${"  ".repeat(i)}k${i}:`);
  const r = bad(tree({ "agents/x.md": FM(ok32) }), /unknown key|nest/i);
  assert.doesNotMatch(r.errors.map((e) => e.message).join("\n"), /deeper than 32/i);
});

test("parse: alias expansion (a billion laughs) is refused, never expanded", () => {
  const lol = ["schema_version: 1", "id: x", "name: X", "role: r", "command: claude", "version: 1", "a: &a [x, x, x, x, x, x, x, x, x]", "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]", "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]"];
  const t0 = Date.now();
  bad(tree({ "agents/x.md": FM(lol) }), /anchor|alias|flow/i);
  assert.ok(Date.now() - t0 < 1000);
});

test("parse: ids that differ only by case are refused, per type", () => {
  bad(tree({ "agents/Wrangler.md": agentMd("Wrangler") }), /case/i);
  bad(tree({ "squads/Drive.md": squadMd("Drive", "trail-boss", []) }), /case/i);
  bad({ ...tree(), "agents/WRANGLER-2.md": agentMd("WRANGLER-2") }, /case/i);
});

test("parse: id must equal the file name and fit the grammar", () => {
  bad(tree({ "agents/a.md": agentMd("b") }), /id.*file name/i);
  bad(tree({ "agents/a b.md": agentMd("a b") }), /id/i);
  bad(tree({ [`agents/${"a".repeat(65)}.md`]: agentMd("a".repeat(65)) }), /id/i);
  bad(tree({ "squads/s.md": squadMd("t", "trail-boss", []) }), /id.*file name/i);
});

test("parse: missing leader, member and soul references are refused", () => {
  bad(tree({ "squads/drive.md": squadMd("drive", "nobody", []) }), /leader.*nobody/i);
  bad(tree({ "squads/drive.md": squadMd("drive", "trail-boss", [["ghost", "G"]]) }), /member.*ghost/i);
  bad(tree({ "agents/x.md": agentMd("x", { soul: "ghost" }) }), /soul.*ghost/i);
  bad(tree({ "agents/x.md": agentMd("x", { soul: "wrangler-2" }) }), /soul/i); // reuse of a reuse
  bad(tree({ "agents/x.md": FM(["schema_version: 1", "id: x", "name: X", "role: r", "command: claude", "version: 1", "soul: wrangler"], "own body\n") }), /soul.*empty body|body.*soul/i);
});

test("parse: an agent id that cannot be a soul name is refused when it carries a body", () => {
  bad(tree({ "agents/Foo_Bar.md": agentMd("Foo_Bar") }), /soul/i);
});

test("parse: field rules", () => {
  bad(tree({ "agents/x.md": agentMd("x", { name: '""' }) }), /name/i);
  bad(tree({ "agents/x.md": agentMd("x", { name: "n".repeat(201) }) }), /name/i);
  bad(tree({ "agents/x.md": agentMd("x", { command: "c".repeat(4001) }) }), /command/i);
  bad(tree({ "agents/x.md": agentMd("x", { command: '""' }) }), /command/i);
  bad(tree({ "agents/x.md": agentMd("x", { role: "r".repeat(1001) }) }), /role/i);
  bad(tree({ "agents/x.md": agentMd("x", { version: 0 }) }), /version/i);
});

test("parse: an unknown harness is a warning, not an error", () => {
  const r = parseFactory(tree({ "agents/x.md": agentMd("x", { command: "mystery --go" }) }));
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.rule === "unknown-harness" && w.path === "agents/x.md"));
});

test("parse: cap+1 on every limit refuses, cap itself passes", () => {
  const many = (n, mk, dir) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${dir}/a${i}.md`, mk(`a${i}`)]));
  const base = { "factory.md": factoryMd() };
  const agents = (n) => ({ ...base, ...many(n, (id) => agentMd(id, {}, ""), "agents") });
  assert.equal(parseFactory(agents(LIMITS.agents)).ok, true);
  bad(agents(LIMITS.agents + 1), /agents/i);
  const squads = (n) => ({ ...agents(1), ...many(n, (id) => squadMd(id, "a0", []), "squads") });
  assert.equal(parseFactory(squads(LIMITS.squads)).ok, true);
  bad(squads(LIMITS.squads + 1), /squads/i);
  const members = (n) => ({ ...agents(1), "squads/s.md": squadMd("s", "a0", Array.from({ length: n }, () => ["a0", "r"])) });
  assert.equal(parseFactory(members(LIMITS.members)).ok, true);
  bad(members(LIMITS.members + 1), /members/i);
  const entries = (n) => ({ ...base, ...Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => [`docs/f${i}.txt`, "x"])) });
  assert.equal(parseFactory(entries(LIMITS.entries)).ok, true);
  bad(entries(LIMITS.entries + 1), /entries/i);
});

test("parse: byte caps at the exact boundary (ignored files isolate them from the soul cap)", () => {
  const bytes = (files) => Object.values(files).reduce((n, v) => n + Buffer.byteLength(v), 0);
  const base = { "factory.md": factoryMd() };
  // one file: exactly 1 MiB passes, 1 MiB + 1 is refused (multibyte counted as bytes)
  assert.equal(parseFactory({ ...base, "docs/a.txt": "x".repeat(LIMITS.fileBytes) }).ok, true);
  bad({ ...base, "docs/a.txt": "x".repeat(LIMITS.fileBytes + 1) }, /1 MiB/);
  assert.equal(parseFactory({ ...base, "docs/a.txt": "é".repeat(LIMITS.fileBytes / 2) }).ok, true);
  // total: counted over the content of every file, ignored ones too (paths are not counted)
  const rest = LIMITS.totalBytes - bytes(base) - LIMITS.fileBytes;
  assert.ok(rest > 0 && rest <= LIMITS.fileBytes);
  const two = (extra) => ({ ...base, "docs/a.txt": "y".repeat(LIMITS.fileBytes), "docs/b.txt": "z".repeat(rest + extra) });
  assert.equal(bytes(two(0)), LIMITS.totalBytes);
  assert.equal(parseFactory(two(0)).ok, true, "total exactly 2 MiB is accepted");
  assert.equal(bytes(two(1)), LIMITS.totalBytes + 1);
  bad(two(1), /2 MiB/);
});

test("parse: indicators that are not plain scalars are refused; quoted equivalents are strings", () => {
  const A = (v) => tree({ "agents/x.md": agentMd("x", { name: v }) });
  for (const v of ["- item", "-", "? key", "?", ": x", ", x", "] x", "} x"]) bad(A(v), /plain|indicator|colon/i);
  for (const v of ["'- item'", '"? key"', "-x", "-5", "a - b", "a ? b", "x-", "?x"]) assert.equal(parseFactory(A(v)).ok, true, v);
  assert.equal(parseFactory(A('"- item"')).agents.find((a) => a.id === "x").name, "- item");
  bad(tree({ "factory.md": FM(["schema_version: 1", "name: - item"]) }), /plain|indicator/i);
});

test("parse: soul text cap, per-file cap and total cap", () => {
  // soul text: 100000 characters at most
  assert.equal(parseFactory(tree({ "agents/big.md": agentMd("big", {}, "x".repeat(LIMITS.soul)) })).ok, true);
  bad(tree({ "agents/big.md": agentMd("big", {}, "x".repeat(LIMITS.soul + 1)) }), /soul text|body/i);
  // per file: an ignored file over 1 MiB is still refused (nothing over the cap is accepted anywhere)
  bad(tree({ "docs/x.txt": "x".repeat(LIMITS.fileBytes + 1) }), /1 MiB|file size|too large/i);
  // total: 3 x 1 MiB
  const chunk = "y".repeat(LIMITS.fileBytes);
  bad(tree({ "docs/a.txt": chunk, "docs/b.txt": chunk, "docs/c.txt": chunk }), /2 MiB|total/i);
  // multibyte counts as bytes
  bad(tree({ "docs/m.txt": "é".repeat(LIMITS.fileBytes / 2 + 1) }), /1 MiB|file size|too large/i);
});

test("parse: file paths: traversal, absolute, backslash, encoded and case-folded duplicates are refused", () => {
  for (const p of ["../x.md", "/abs.md", "agents/../x.md", "agents\\x.md", "agents/%2e%2e.md", "a/./b.md", "agents//x.md", ".git/config", "agents/.git/x.md", "agents/x\u0000.md"]) {
    bad(tree({ [p]: "x" }), /path/i);
  }
  bad({ ...tree(), "AGENTS/x.txt": "a", "agents/X.txt": "b", "agents/x.TXT": "c", "Agents/x.txt": "d" }, /case|path/i);
  bad({ ...tree(), "docs/A.md": "a", "docs/a.md": "b" }, /case|path/i);
});

test("parse: not a map of strings is refused", () => {
  for (const v of [null, undefined, "x", [], 5]) assert.equal(parseFactory(v).ok, false);
  bad({ "factory.md": 5 }, /text|string/i);
});

test("parse: errors never echo a secret-shaped value, key, id or path", () => {
  const cases = [
    tree({ "agents/x.md": agentMd("x", { command: `claude --token ${GHP}`, extra: [`${GHP}: 1`] }) }),
    tree({ "agents/x.md": agentMd("x", { extra: [`mystery: ${GHP}`] }) }),
    tree({ "agents/x.md": agentMd("x", { name: GHP, version: `"${ANT}"` }) }),
    tree({ [`agents/${GHP}.md`]: agentMd(GHP) }),
    tree({ "squads/drive.md": squadMd("drive", GHP, [[ANT, "r"]]) }),
    tree({ "agents/x.md": agentMd("x", { soul: ANT }) }),
    tree({ [`docs/${GHP}/../x.md`]: "x" }),
    tree({ "factory.md": factoryMd([`${ANT}: 1`]) }),
    tree({ "agents/x.md": agentMd("x", { extra: [`anchor: &${GHP} 1`, `bad: *${ANT}`] }) }),
  ];
  for (const files of cases) {
    const r = parseFactory(files);
    assert.equal(r.ok, false);
    const text = JSON.stringify(r);
    assert.ok(!text.includes(GHP) && !text.includes(ANT), `a secret-shaped value was echoed: ${text.slice(0, 300)}`);
  }
});

test("parse: a secret-shaped value in a valid field does not fail the parse (the importer scan owns that)", () => {
  const r = parseFactory(tree({ "agents/x.md": agentMd("x", { command: `claude --token ${GHP}` }) }));
  assert.equal(r.ok, true);
  assert.ok(!JSON.stringify(r.errors ?? []).includes(GHP));
});

test("parse: pure and deterministic, and does not mutate its input", () => {
  const files = tree();
  const snap = JSON.stringify(files);
  const a = parseFactory(files), b = parseFactory(files);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(files), snap);
});

test("parse: __proto__ and constructor keys and ids are plain data", () => {
  bad(tree({ "agents/x.md": agentMd("x", { extra: ["__proto__: 1"] }) }), /unknown key/i);
  const r = parseFactory(tree({ "agents/constructor.md": agentMd("constructor") }));
  assert.equal(r.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(r.souls, "constructor"), true);
  const p = parseFactory(tree({ "agents/__proto__.md": agentMd("__proto__", {}, "") }));
  assert.equal(p.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(p.souls, "__proto__"), false);
  assert.equal(p.agents.some((a) => a.id === "__proto__"), true);
});

test("parse: coordinator frontmatter is a boolean, optional, and unique across agents", () => {
  const r = parseFactory(tree({ "agents/boss.md": agentMd("boss", { extra: ["coordinator: true"] }) }));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.agents.find((a) => a.id === "boss").coordinator, true);
  assert.equal("coordinator" in r.agents.find((a) => a.id === "wrangler"), false, "a missing coordinator key stays absent");
  bad(tree({ "agents/boss.md": agentMd("boss", { extra: ["coordinator: yes"] }) }), /coordinator/i);
  bad(tree({
    "agents/boss.md": agentMd("boss", { extra: ["coordinator: true"] }),
    "agents/boss-2.md": agentMd("boss-2", { extra: ["coordinator: true"] }),
  }), /coordinator/i);
});
