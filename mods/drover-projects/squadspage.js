// The Squads page (T-MXTPTG5M3YS): the Squads | Agents switch with counts and the rows of each table. Pure: the config goes in, what the page draws comes out.
export const TABS = ["squads", "agents"];
export const EMPTY_TEXT = { squads: "No squads yet. Press + New squad, or set a factory and review its import.", agents: "No agents yet. Press + New agent, or set a factory and review its import." };

export const tabLabel = (tab, n) => `${tab === "agents" ? "Agents" : "Squads"} · ${n}`;
export const nextTab = (tab) => TABS[(TABS.indexOf(tab) + 1) % TABS.length] ?? "squads";
export const newLabel = (tab) => (tab === "agents" ? "+ New agent" : "+ New squad");

// cfg: { agents, squads } (runs.js config). o: { tab, envs } (envs: agent id -> number of saved env names).
export function buildSquadsPage(cfg, { tab = "squads", envs = {} } = {}) {
  const t = TABS.includes(tab) ? tab : "squads";
  const nameOf = (id) => cfg.agents.find((a) => a.id === id)?.name ?? id;
  const rows = t === "squads"
    ? cfg.squads.map((s) => ({ id: s.id, name: s.name, leader: nameOf(s.leader), members: s.members.length, detail: [s.leader, ...s.members.map((m) => m.agent)].map(nameOf).join(" + "), version: s.version }))
    : cfg.agents.map((a) => ({
      id: a.id, name: a.name, command: a.command, soul: a.soul || "", env: envs[a.id] ?? 0, version: a.version,
      detail: (a.soul ? `soul ${a.soul} · ` : "") + a.command + (a.instructions ? " · instructions" : "") + (envs[a.id] ? ` · ${envs[a.id]} env` : ""),
    }));
  return {
    tab: t, newLabel: newLabel(t), rows, empty: rows.length ? null : t,
    tabs: [["squads", cfg.squads.length], ["agents", cfg.agents.length]].map(([id, n]) => ({ id, text: tabLabel(id, n), on: id === t })),
  };
}
