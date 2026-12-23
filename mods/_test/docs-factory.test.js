// Documentation contract: the custom factory and Main coordinator stories stay visible to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("README and first-run docs say Drover ships zero built-ins and can use a self-hosted factory", () => {
  for (const rel of ["README.md", "docs/getting-started.md", "docs/agents.md"]) {
    const text = read(rel);
    assert.ok(/zero built-in agents, squads, or souls/.test(text), `${rel}: zero built-ins`);
    assert.ok(/build and host (your own|a custom) squad factory/.test(text), `${rel}: self-hosted factory`);
  }
  assert.ok(read("README.md").includes("public or private"), "README names public and private hosting");
  assert.ok(read("docs/getting-started.md").includes("left nav → `Drover`"), "getting started names the settings path");
});

test("agents documentation gives the factory layout, hosting URL forms, and private-repo rule", () => {
  const text = read("docs/agents.md");
  for (const s of ["`factory.md`", "`agents/<id>.md`", "`agents/_herd.md`", "`squads/<id>.md`", "GitHub", "GitLab", "public or private", "credential helper", "never put a token in the URL"]) assert.ok(text.includes(s), s);
  assert.ok(!text.includes("squads/<id>.json"), "the implemented squad file extension is .md");
  assert.ok(text.includes("Rows that already exist and differ are kept unchanged by default"), "factory updates keep local rows by default");
  assert.ok(text.includes("Refreshing the factory later never changes the copies you already imported"), "refresh never overwrites local rows");
  assert.ok(text.includes("explicitly pick **Update**"), "Review import documents explicit opt-in updates");
});

test("factory publishing docs require reading the whole exported herd before pushing", () => {
  const warning = "The export contains the whole saved herd, including soul texts, and its secret scan is best effort: read every generated file before publishing.";
  for (const rel of ["docs/agents.md", "docs/getting-started.md", "docs/guides/share-a-herd.md"]) {
    const text = read(rel);
    assert.ok(text.includes(warning), `${rel}: best-effort scan warning`);
    assert.ok(/commit and push the reviewed/i.test(text), `${rel}: push only the reviewed folder`);
  }
});

test("agents and project docs explain coordinator resolution and dynamic labels", () => {
  const text = read("docs/agents.md");
  for (const s of ["`coordinator: true`", "at most one Main coordinator", "`id === \"drover\"`", "**Main coordinator**", "**Open <Name>**", "**Go to <Name>**", "**Report to <Name>**"]) assert.ok(text.includes(s), s);
  const project = read("docs/guides/project-drover.md");
  assert.ok(project.includes("`coordinator: true`"), "project guide names the marker");
  assert.ok(project.includes("`id === \"drover\"`"), "project guide names the fallback");
  assert.ok(project.includes("No Main coordinator is configured"), "project guide names the absent-coordinator state");
  assert.ok(project.includes("mark it **Main coordinator**"), "project guide gives the remedy");
});

test("configuration and contributor conventions point at the custom factory setting", () => {
  assert.ok(read("docs/configuration.md").includes("Factory URL"), "configuration names Factory URL");
  assert.ok(read("docs/guides/share-a-herd.md").includes("`drover agents export --factory <dir>`"), "share guide bootstraps a factory");
  const conv = read("conv/02-agents.md");
  for (const s of ["zero built-in agents, squads, or souls", "build and host their own squad factory", "Factory URL", "`coordinator: true`", "`id === \"drover\"`"]) assert.ok(conv.includes(s), `conv: ${s}`);
});
