// T3 tabs (T-MXTFCOSXCVA): the pure rules of the T3-style bar. No herdr import: node --test runs this file.
// Canonical copy lives in mods/_lib; install.sh copies it into each drover-* mod.
//
//   t3View({ space, agents, terminals, last })  the header split. The breadcrumb holds the agent in view (its tab is not in the strip)
//       and its parent agent (same). The strip holds the viewed agent's sub-agents and the tabs with no agent. The popover lists every
//       agent of the space, in tab order, and `order` is that same list (setAgentOrder follows it).
//   closePlan({ space, closingId, agents, terminals })  what to do around closing a tab. Herdr marks an agent "seen" (Done -> idle) the
//       moment its tab is shown, and after closing the tab in view it shows a neighbour by its own pick. So: select, by code, the nearest
//       tab that holds no Done agent first; if every other tab holds one, select the nearest and give its unread back (herdr.seen = turn - 1).

const turnOf = (terms, address) => Number(terms.find((x) => x.address === address)?.turn) || 0;

export function t3View({ space, agents = [], terminals = [], last = null }) {
  const tabs = space?.tabs ?? [];
  const tabIds = new Set(tabs.map((t) => t.id));
  const idx = new Map(tabs.map((t, i) => [t.id, i]));
  const mine = agents.filter((a) => tabIds.has(a.tab)).sort((a, b) => idx.get(a.tab) - idx.get(b.tab));
  const byAddr = new Map(mine.map((a) => [a.address, a]));
  const parentOf = (a) => { const p = terminals.find((x) => x.address === a.address)?.parent; return p && byAddr.has(p) ? byAddr.get(p) : null; };
  const under = (a, top) => { for (let p = parentOf(a), n = 0; p && n < 32; p = parentOf(p), n++) if (p.address === top.address) return true; return false; };
  const row = (a) => ({ address: a.address, tabId: a.tab, name: a.title || a.tab_name || a.address, status: a.status });

  const active = tabs.find((t) => t.active) ?? null;
  const here = mine.filter((a) => a.tab === active?.id);
  const viewedAgent = here.find((a) => a.focused) ?? here.find((a) => !parentOf(a)) ?? here[0] ?? (last ? byAddr.get(last) : null) ?? null; // split panes: the focused agent is the one in view
  const parentAgent = viewedAgent ? parentOf(viewedAgent) : null;
  const family = new Set(viewedAgent ? mine.filter((a) => under(a, viewedAgent)).map((a) => a.tab) : []);
  const hidden = new Set([viewedAgent?.tab, parentAgent?.tab].filter(Boolean));
  const holds = new Set(mine.map((a) => a.tab));
  const strip = tabs.filter((t) => !hidden.has(t.id) && (!holds.has(t.id) || family.has(t.id))).map((t) => t.id);
  const popover = mine.map((a) => ({ ...row(a), active: a.address === viewedAgent?.address }));
  // Every tab in tab order (the project popover of the agent sidebar, T-MXTFCP5TN5O): an agent row per agent, a tab row for a tab that holds no agent.
  const list = tabs.flatMap((t) => (holds.has(t.id) ? popover.filter((r) => r.tabId === t.id).map((r) => ({ kind: "agent", ...r })) : [{ kind: "tab", tabId: t.id, name: t.name, active: Boolean(t.active) }]));
  return {
    project: space?.name ?? "",
    viewed: viewedAgent ? row(viewedAgent) : null,
    parent: parentAgent ? row(parentAgent) : null,
    viewedTab: viewedAgent?.tab ?? null,
    strip, popover, list, order: popover.map((r) => r.address),
  };
}

export function closePlan({ space, closingId, agents = [], terminals = [] }) {
  const tabs = space?.tabs ?? [];
  const at = tabs.findIndex((t) => t.id === closingId);
  if (at < 0 || !tabs[at].active || tabs.length < 2) return { select: null, payBack: [] };
  const done = (t) => agents.filter((a) => a.tab === t.id && a.status === "done");
  const near = tabs.map((t, i) => ({ t, d: Math.abs(i - at), right: i > at })).filter((x) => x.t.id !== closingId)
    .sort((a, b) => a.d - b.d || Number(b.right) - Number(a.right)).map((x) => x.t);
  const safe = near.find((t) => done(t).length === 0);
  if (safe) return { select: safe.id, payBack: [] };
  const pick = near[0];
  return { select: pick.id, payBack: done(pick).map((a) => ({ address: a.address, turn: turnOf(terminals, a.address) })).filter((x) => x.turn > 0).map((x) => ({ address: x.address, seen: x.turn - 1 })) };
}
