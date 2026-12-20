// The Sources page (T-MXTPTGIHA1S): the GitHub | Jira switch with counts, the table rows and the header text the artboard draws. Pure: no host, no clock (callers pass `now`).
export const TABS = ["github", "jira"];
export const KEY = "drover.sources.tab"; // the last choice, kept in the shared state
export const STACK = "sources-body"; // the layout stack that holds one child per source
const CHILD = { github: "sources-github", jira: "sources-jira" };
export const EMPTY_TEXT = { github: "No GitHub issues to show. Add a scope or change the query.", jira: "No Jira issues to show. Change the query." };

export const tabOf = (saved) => (TABS.includes(saved) ? saved : "github");
export const childOf = (tab) => CHILD[tabOf(tab)];
export const tabLabel = (tab, n) => `${tab === "jira" ? "Jira" : "GitHub"} · ${n}`;

// o: { tab, github, jira } (the counts of the two lists).
export function buildSourcesPage({ tab, github = 0, jira = 0 } = {}) {
  const t = tabOf(tab);
  return { tab: t, tabs: TABS.map((id) => ({ id, text: tabLabel(id, id === "jira" ? jira : github), on: id === t })) };
}

// GitHub keys are "owner/repo#171" (shown "#171"); Jira keys are shown as they are.
// With results from several repositories (`multi`), GitHub shows the whole key ("owner/repo#171"): a bare number would not tell them apart.
export const issueText = (kind, item, multi = false) => (kind === "github" && !multi ? String(item.key ?? "").match(/#(\d+)$/)?.[0] ?? String(item.key ?? "") : String(item.key ?? ""));
export const isMulti = (kind, items) => kind === "github" && new Set((items ?? []).map((i) => i.repo)).size > 1;
// GitHub: the labels. Jira has no labels in its list: the issue type and the status take the column.
export const labelsText = (kind, item) => (kind === "github" ? (item.labels ?? []) : [item.type, item.status]).filter(Boolean).join(", ");

// The artboard's Updated column: today, yesterday, then 2d, 5d, ...
const ago = (ms, now) => { const d = Math.floor((now - ms) / 86400000); return d < 1 ? "today" : d === 1 ? "yesterday" : `${d}d`; };

export function refreshedText({ at, loading = false, partial = false, now = Date.now() } = {}) {
  if (loading) return "Loading…";
  if (!at) return "Never refreshed";
  const m = Math.floor((now - at) / 60000);
  const when = m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
  return `Refreshed ${when}${partial ? " · partial: more results exist" : ""}`;
}

// card: the board card made from this issue, or null.
export const rowOf = (kind, item, card, now = Date.now(), multi = false) => ({
  id: item.id, issue: issueText(kind, item, multi), title: item.title, labels: labelsText(kind, item),
  updated: item.updated == null ? "" : ago(item.updated, now), linked: card?.id ?? null, url: item.url,
});
