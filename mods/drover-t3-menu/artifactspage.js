// Canonical copy lives in mods/_lib. The Artifacts page (T-MXTPAUGDZB4): the Markdown files under <config>/work/<project id>/ as a folded tree.
// Pure: no host, no disk, no clock (callers pass `now`). The scan (a list of { rel, size, mtime }) is indexed once; a page is built from the index
// and only the rows of OPEN groups are produced, so a 2,000-file tree stays a few dozen rows until the person opens a group.
export const FREE = "_free";
export const SHOW_FILES = 3; // files per folder before "Show N more"
export const SHOW_FILES_FILTER = 5; // the same while a filter is on
export const SHOW_SECTIONS = 6; // folders (with Lane logs and Loose files) per project before "Show N more folders"
export const MAX_READ = 262144; // bytes of one file the reader loads
export const MAX_FILES = 20000; // entries of one scan the page keeps (a runaway folder never grows the model)
export const ORDER_OPTIONS = [["newest", "Newest first"], ["name", "Name A–Z"]];

const BAD = /[\\\u0000-\u001f\u007f]/;
// A path below the work folder: relative, no "." or ".." or empty part, no backslash or control character, ends in ".md" with a name before it. Else null.
export function safeRel(rel) {
  if (typeof rel !== "string" || !rel || rel.length > 1024 || BAD.test(rel) || rel.startsWith("/")) return null;
  const parts = rel.split("/");
  if (parts.length < 2 || parts.some((p) => !p || p === "." || p === "..")) return null;
  return /^.+\.md$/i.test(parts[parts.length - 1]) ? rel : null;
}
// The absolute path of a safe rel under an absolute root, else null.
export function absPath(root, rel) {
  if (typeof root !== "string" || !root.startsWith("/") || !safeRel(rel)) return null;
  return `${root.replace(/\/+$/, "")}/${rel}`;
}

export function countText(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
const plural = (n, one, many) => `${countText(n)} ${n === 1 ? one : many}`;
const pad = (n) => String(n).padStart(2, "0");
const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const day = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "19:53" today, "Dec 11" this year, "Nov 28, 2025" before.
const finitePos = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
export function timeText(ms, now) {
  if (!Number.isFinite(ms)) return "—";
  const ref = Number.isFinite(now) ? now : Date.now();
  const d = new Date(ms), n = new Date(ref);
  if (day(ms) === day(ref)) return clock(d);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === n.getFullYear() ? "" : `, ${d.getFullYear()}`}`;
}
export function sizeText(n) {
  const v = finitePos(n);
  if (v < 1024) return `${v} B`;
  return v < 1048576 ? `${(v / 1024).toFixed(1)} KB` : `${(v / 1048576).toFixed(1)} MB`;
}

const isLane = (name) => /^lane-.+\.md$/i.test(name);
const byNewest = (a, b) => b.mtime - a.mtime || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);

// entries: [{ rel, size, mtime }] from the scan. Unsafe, hidden-folder and non-Markdown entries are dropped here, once.
export function buildIndex(entries) {
  const files = [], byRel = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    if (files.length >= MAX_FILES) break;
    const rel = safeRel(e?.rel);
    if (!rel || byRel.has(rel)) continue;
    const parts = rel.split("/");
    if (parts.slice(0, -1).some((p) => p.startsWith("."))) continue; // .git, .drover and friends hold no artifacts
    const [project, ...rest] = parts, name = rest[rest.length - 1];
    const x = { rel, project, folder: rest.length > 1 ? rest[0] : null, sub: rest.slice(1, -1), name, size: finitePos(e.size), mtime: finitePos(e.mtime) };
    x.kind = x.folder ? "folder" : isLane(name) ? "lane" : "loose";
    files.push(x); byRel.set(rel, x);
  }
  files.sort(byNewest);
  return { files, byRel };
}

function projectInfo(id, names) {
  const hit = (Array.isArray(names) ? names : []).find((p) => p?.id === id && typeof p.name === "string" && p.name);
  if (id === FREE) return { name: "No project", tag: FREE, other: true };
  return hit ? { name: hit.name, tag: null, other: false } : { name: "Unknown project", tag: id, other: true };
}

const secKey = (x) => (x.kind === "folder" ? `${x.project}/${x.folder}/` : `${x.project}#${x.kind}`);
const secName = (x) => (x.kind === "folder" ? `${x.folder}/` : x.kind === "lane" ? "Lane logs" : "Loose files");
const secTag = (x) => (x.kind === "lane" ? "lane-*.md" : x.kind === "loose" ? "top level" : null);

// The name shown in a folder: the path below it ("a/b.md" for a nested file).
const shownName = (x) => (x.kind === "folder" ? [...x.sub, x.name].join("/") : x.name);
const whereOf = (x) => (x.kind === "folder" ? `${x.folder}/` : x.kind === "lane" ? "lane log" : "");

// o: { projects: [{ id, name }], query, selected (a rel), open: { key: bool }, more: { key: bool }, order: "newest"|"name", only: project id, now }
export function buildPage(index, o = {}) {
  const files = Array.isArray(index?.files) ? index.files.filter((x) => x && typeof x === "object" && typeof x.rel === "string" && typeof x.project === "string" && typeof x.name === "string") : [];
  const byRel = index?.byRel instanceof Map ? index.byRel : new Map(files.map((x) => [x.rel, x]));
  const now = Number.isFinite(o.now) ? o.now : Date.now(), names = o.projects, order = o.order === "name" ? "name" : "newest";
  const q = String(o.query ?? "").trim().toLowerCase(), open = o.open ?? {}, more = o.more ?? {};
  const projectsAll = new Map();
  for (const x of files) { if (!projectsAll.has(x.project)) projectsAll.set(x.project, { id: x.project, info: projectInfo(x.project, names), files: [] }); projectsAll.get(x.project).files.push(x); }
  const known = [...projectsAll.values()].filter((p) => !p.info.other).length, other = projectsAll.size - known;
  const header = `${plural(files.length, "Markdown file", "Markdown files")}${files.length ? ` · ${plural(known, "project", "projects")}${other ? ` + ${countText(other)} other` : ""}` : ""}`;
  const cmpName = (a, b) => (a.info.name.toLowerCase() < b.info.name.toLowerCase() ? -1 : a.info.name.toLowerCase() > b.info.name.toLowerCase() ? 1 : a.id < b.id ? -1 : 1);
  const projects = [...projectsAll.values()].sort(order === "name" ? cmpName : (a, b) => byNewest(a.files[0], b.files[0]));
  const projectIds = projects.map((p) => p.id);
  const only = o.only && projectsAll.has(o.only) ? o.only : null;
  const matches = (x, p) => !q || `${p.info.name} ${x.rel}`.toLowerCase().includes(q);
  const sel = o.selected ? byRel.get(o.selected) : null;
  const rows = [];
  let hits = 0, selMatches = false;

  const fileRow = (x, level, extra) => {
    const name = shownName(x), i = q ? name.toLowerCase().indexOf(q) : -1;
    return { kind: "file", key: x.rel, rel: x.rel, level, name, pre: i < 0 ? name : name.slice(0, i), hit: i < 0 ? "" : name.slice(i, i + q.length), post: i < 0 ? "" : name.slice(i + q.length),
      where: "", meta: timeText(x.mtime, now), selected: x.rel === o.selected, dim: false, mono: /^(T-|lane-)/.test(name) || /^[A-Z]-[A-Z0-9]{6,}/.test(name), ...extra };
  };
  const moreRow = (key, text, level) => ({ kind: "more", key, level, name: text });

  let shownProjects = 0;
  for (const p of projects) {
    if (only && p.id !== only) continue;
    const mine = p.files.filter((x) => matches(x, p)); // newest first already
    if (!mine.length) continue;
    hits += mine.length;
    if (sel && mine.includes(sel)) selMatches = true;
    const pOpen = q ? true : open[p.id] ?? shownProjects === 0;
    shownProjects++;
    rows.push({ kind: "group", key: p.id, level: 1, name: p.info.name, tag: p.info.tag, sub: `${p.info.tag ? `${p.info.tag} · ` : ""}${plural(mine.length, "file", "files")}`, mono: Boolean(p.info.tag), meta: timeText(mine[0].mtime, now), open: pOpen });
    if (!pOpen) continue;
    if (q) { // flat: the matching files of the project, newest first, where they live beside each name
      const cap = more[p.id] ? mine.length : SHOW_FILES_FILTER;
      for (const x of mine.slice(0, cap)) rows.push(fileRow(x, 2, { where: whereOf(x), name: flatName(x), ...hitOf(x, q) }));
      if (mine.length > cap) rows.push(moreRow(p.id, `Show ${countText(mine.length - cap)} more`, 2));
      continue;
    }
    const secs = new Map();
    for (const x of mine) { const k = secKey(x); if (!secs.has(k)) secs.set(k, { key: k, x, files: [] }); secs.get(k).files.push(x); }
    const list = [...secs.values()].sort(order === "name" ? (a, b) => (secName(a.x).toLowerCase() < secName(b.x).toLowerCase() ? -1 : 1) : (a, b) => byNewest(a.files[0], b.files[0]));
    const capSecs = more[`${p.id}#sections`] ? list.length : SHOW_SECTIONS;
    let realFolders = 0;
    for (const s of list.slice(0, capSecs)) {
      const real = s.x.kind === "folder";
      const sOpen = open[s.key] ?? (real && shownProjects === 1 && pOpen && open[p.id] === undefined && ++realFolders <= 2);
      rows.push({ kind: "group", key: s.key, level: 2, name: secName(s.x), tag: secTag(s.x), sub: `${secTag(s.x) ? `${secTag(s.x)} · ` : ""}${plural(s.files.length, "file", "files")}`, mono: s.x.kind === "lane", meta: timeText(s.files[0].mtime, now), open: Boolean(sOpen) });
      if (!sOpen) continue;
      const cap = more[s.key] ? s.files.length : SHOW_FILES;
      for (const x of s.files.slice(0, cap)) rows.push(fileRow(x, 3));
      if (s.files.length > cap) rows.push(moreRow(s.key, `Show ${countText(s.files.length - cap)} more`, 3));
    }
    if (list.length > capSecs) rows.push(moreRow(`${p.id}#sections`, `Show ${countText(list.length - capSecs)} more folders`, 2));
  }

  const hidden = Boolean(q && sel && !selMatches);
  if (hidden) {
    rows.unshift(fileRow(sel, 1, { where: sel.folder ? `selected · ${sel.folder}/` : "selected", dim: true, selected: true, pre: shownName(sel), hit: "", post: "" }));
  }
  return {
    header, rows, hiddenByFilter: hidden, projectIds,
    projectOptions: projects.map((p) => ({ id: p.id, name: p.info.name, tag: p.info.tag })),
    countLine: q ? plural(hits, "match", "matches").replace(/^(\d[\d,]*) matchs?$/, "$1 match") : order === "name" ? "A–Z" : "newest first",
    orderLabel: `${ORDER_OPTIONS.find(([id]) => id === order)?.[1] ?? ORDER_OPTIONS[0][1]} ▾`,
    projectLabel: `${only ? projectInfo(only, names).name : "All projects"} ▾`,
    empty: rows.length ? null : files.length ? "no-match" : "none",
  };
}
const flatName = (x) => [...x.sub, x.name].join("/"); // the path below the folder, as in browse
function hitOf(x, q) {
  const name = flatName(x), i = name.toLowerCase().indexOf(q);
  return { pre: i < 0 ? name : name.slice(0, i), hit: i < 0 ? "" : name.slice(i, i + q.length), post: i < 0 ? "" : name.slice(i + q.length) };
}

// The reader's header from an indexed file: crumbs (project name, folders, file), "today 19:53" and the size.
export function readerHead(x, names, now = Date.now()) {
  if (!x || typeof x.rel !== "string") return null;
  const ref = Number.isFinite(now) ? now : Date.now();
  let when = "—";
  if (Number.isFinite(x.mtime)) {
    const d = new Date(x.mtime), t = clock(d);
    const dd = Math.round((day(ref) - day(x.mtime)) / 86400000);
    when = dd === 0 ? `today ${t}` : dd === 1 ? `yesterday ${t}` : `${timeText(x.mtime, ref)} ${t}`;
  }
  return { crumbs: [projectInfo(x.project, names).name, ...x.rel.split("/").slice(1)], when, size: sizeText(x.size) };
}

export const EMPTY_TEXT = { none: "No Markdown files yet. Agents write plans, scouts and reviews to the work folder.", "no-match": "No file matches. Clear the filter to see every file." };
