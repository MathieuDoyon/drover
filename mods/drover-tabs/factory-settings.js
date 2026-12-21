// Settings > Squads & factory (F5, T-MXTQGZ4E3W4): the state of the factory URL field and its Check. Pure: the URL parser and the refresh are injected,
// so node --test runs it. Check only ever calls refresh (the cache fetch of factory-fetch.js); nothing here imports, launches or writes an agent.
// Every result is applied only when it still belongs to the latest edit or Check (a request token), so a late older answer is dropped.

export const DEFAULT_URL = "https://github.com/MathieuDoyon/drover/tree/main/factory";

// One label and one glyph per state: the state is never carried by color alone.
export const LABELS = {
  idle: { label: "Not checked", icon: "○" },
  loading: { label: "Checking…", icon: "…" },
  fresh: { label: "Found", icon: "✓" },
  empty: { label: "Nothing found", icon: "∅" },
  stale: { label: "Offline, last copy", icon: "◷" },
  unavailable: { label: "Not reachable", icon: "✕" },
  error: { label: "Link not accepted", icon: "⚠" },
  ambiguous: { label: "Choose one", icon: "?" },
};

const FAILED = "The factory could not be fetched.";
const fieldsOf = (p) => (p && p.ok ? { host: p.host, repo: p.repo, branch: p.defaultBranch || p.branch === null ? "default branch" : p.branch, folder: `/${p.folder}` } : null);
const resolvedOf = (r) => (r && typeof r === "object" && typeof r.host === "string" && typeof r.repo === "string" && typeof r.folder === "string" ? { ok: true, host: r.host, repo: r.repo, branch: typeof r.branch === "string" ? r.branch : null, folder: r.folder } : null);

export function createFactorySettings({ parseUrl, refresh, saved = "" }) {
  let url = typeof saved === "string" ? saved : "";
  let token = 0;
  let status = "idle";
  let result = null; // { count, checkedAt, message, candidates }
  let chosen = null; // the reading the person picked for an ambiguous link
  let resolved = null; // the host, repo, branch and folder the fetch settled on (a slash branch is only known after the remote was asked)
  let good = null; // the url whose Check found a factory, or null
  let firstRun = url.trim() === "";

  const reset = () => { token++; status = "idle"; result = null; chosen = null; resolved = null; good = null; };

  async function run(parsed) {
    const mine = ++token;
    status = "loading";
    result = null;
    resolved = null;
    let r;
    try { r = await refresh(parsed, { force: true }); } catch { r = { state: "unavailable", error: "failed", message: FAILED }; }
    if (mine !== token) return;
    r = r && typeof r === "object" ? r : { state: "unavailable", message: FAILED };
    const count = r.count && typeof r.count === "object" ? { agents: Number(r.count.agents) || 0, squads: Number(r.count.squads) || 0 } : null;
    const base = { count: null, checkedAt: null, message: typeof r.message === "string" ? r.message : "", candidates: null };
    if (r.code === "ambiguous" && Array.isArray(r.candidates) && r.candidates.length > 1) {
      status = "ambiguous";
      result = { ...base, candidates: r.candidates.map(({ repo, branch, folder }) => ({ repo, branch, folder })) };
      return;
    }
    if ((r.state === "fresh" || r.state === "stale") && count) {
      const empty = r.state === "fresh" && count.agents + count.squads === 0; // stale wins: an offline copy never reads as "nothing found"
      status = empty ? "empty" : r.state;
      resolved = resolvedOf(r.resolved);
      result = { ...base, count, checkedAt: r.fetchedAt ?? null };
      if (!empty) { good = url; firstRun = false; }
      return;
    }
    status = "unavailable";
    result = { ...base, message: base.message || FAILED };
  }

  return {
    setUrl(text) {
      const next = typeof text === "string" ? text : "";
      if (next === url) return;
      url = next;
      reset();
    },
    useSuggestion() { this.setUrl(DEFAULT_URL); },
    async check() {
      const parsed = parseUrl(url);
      if (!parsed.ok) { reset(); status = "error"; result = { count: null, checkedAt: null, message: parsed.message, candidates: null }; return; }
      chosen = null;
      await run(parsed);
    },
    // Picks one reading of an ambiguous link and checks exactly that one (D9: never guessed).
    async choose(i) {
      const cands = status === "ambiguous" ? result.candidates : null;
      const c = cands?.[i];
      if (!c) return;
      const p = parseUrl(url);
      if (!p.ok) return;
      chosen = { ok: true, host: p.host, repo: c.repo, branch: c.branch, folder: c.folder, defaultBranch: false, ambiguous: false, candidates: [c] };
      await run(chosen);
    },
    view() {
      const parsed = resolved ?? chosen ?? parseUrl(url);
      return {
        status, ...LABELS[status], url, firstRun,
        suggestion: firstRun ? DEFAULT_URL : null,
        fields: status === "error" ? null : fieldsOf(parsed),
        count: result?.count ?? null,
        checkedAt: result?.checkedAt ?? null,
        message: result?.message ?? "",
        candidates: result?.candidates ?? null,
        saveUrl: good,
      };
    },
  };
}
