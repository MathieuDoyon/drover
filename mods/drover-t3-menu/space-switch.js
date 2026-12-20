// Modified for Drover from herdr-t3 (Apache-2.0; see NOTICE).
import { agentKids, kidStatus, ownStatus, stillSettled, treeStatus } from "./tree.js";
import { namer, programOf } from "./name.js";

// The nearest live agent with a pane above an address. Reuse the answer for intermediate shells and pane-less agents.
export function paneAncestors(byAddress, byAgent) {
  const cache = new Map();
  return (address) => {
    const visited = new Set();
    let parent = byAddress.get(address)?.parent, found = null;
    while (byAddress.get(parent)?.state === "live" && !visited.has(parent)) {
      if (byAgent.has(parent)) { found = byAgent.get(parent); break; }
      if (cache.has(parent)) { found = cache.get(parent); break; }
      visited.add(parent);
      parent = byAddress.get(parent).parent;
    }
    for (const addr of visited) cache.set(addr, found);
    return found;
  };
}

function groupByTab(list) {
  const grouped = new Map();
  for (const item of list) {
    const tab = item.tab, group = grouped.get(tab);
    if (group) group.push(item); else grouped.set(tab, [item]);
  }
  return grouped;
}

// Agents and their local branches in tab order, then non-agent terminal panes in the space.
export function spaceSwitchEntries({ space, all, every, ps, f, inbox, now = Date.now() }) {
  if (!space) return [];
  const tabs = space.tabs ?? [];
  const name = namer({ terminals: all, agents: every });
  const byAddress = new Map(all.map((k) => [k.address, k]));
  /** @type {Map<string, Pick<import("herdr").AgentInfo, "address" | "pane" | "tab" | "title" | "program" | "status" | "focused">>} */
  const byAgent = new Map(every.map((a) => [a.address, a]));
  const listed = new Map(every.map((a) => [a.address, a.status]));
  // A sub-agent may already have a pane before its first report puts it in agents().
  for (const p of ps) {
    const k = byAddress.get(p.terminal);
    if (k?.state === "live" && k.parent && (k.status != null || k.program?.agent) && !byAgent.has(p.terminal)) {
      byAgent.set(p.terminal, { ...p, address: p.terminal, status: kidStatus(k, listed) });
    }
  }
  const agentsByTab = groupByTab(byAgent.values()), panesByTab = groupByTab(ps);
  const localTabs = new Set(tabs.map((c) => c.id));
  const above = paneAncestors(byAddress, byAgent);
  const entries = [], seen = new Set(), children = new Map(), busyByAddress = new Map();
  const childrenOf = (address) => {
    if (!children.has(address)) children.set(address, agentKids(all, address));
    return children.get(address);
  };
  // Roll up the whole tree, including agents in other spaces. The shared status rules only need these two signals.
  const busyBelow = (address) => {
    if (busyByAddress.has(address)) return busyByAddress.get(address);
    const busy = new Set();
    busyByAddress.set(address, busy);
    for (const k of childrenOf(address)) {
      const st = kidStatus(k, listed);
      if (st === "working") busy.add("working");
      if (st === "blocked" || st === "error") busy.add("blocked");
      for (const word of busyBelow(k.address)) busy.add(word);
    }
    return busy;
  };

  const agentHere = (a, address) => Boolean(f?.pane ? a.pane === f.pane : f?.terminal ? address === f.terminal : a.focused);
  const addAgent = (address, k, a, depth) => {
    if (seen.has(address) || (a && !localTabs.has(a.tab))) return;
    seen.add(address);
    const root = depth === 0;
    const own = root ? ownStatus(a.status, address, all) : kidStatus(k, listed);
    const kids = root || (a && own === "done") ? [...busyBelow(address)] : [];
    const st = root ? treeStatus(own, kids) : own;
    const snoozedUntil = Number(k?.labels?.snoozed);
    const napping = snoozedUntil > now;
    const done = st === "done" && (!a || !stillSettled(k, a.status, kids));
    const snoozed = root && inbox && napping && st !== "working" && st !== "blocked";
    entries.push({
      kind: "agent", id: `space-item-${address}`, address, listed: listed.has(address), depth,
      label: a ? name(a) : (k.name || k.template || k.program?.name || address), program: a?.program ?? k?.program,
      status: st, newsDone: done && !(a && napping), snoozed,
      snoozedUntil: snoozed || (a && done && napping) ? snoozedUntil : Infinity,
      since: k?.status_ms || k?.created_ms || 0,
      here: a ? agentHere(a, address) : (f?.terminal === address || f?.agent === address),
    });
    for (const child of childrenOf(address)) addAgent(child.address, child, byAgent.get(child.address), depth + 1);
  };

  for (const c of tabs) {
    for (const a of agentsByTab.get(c.id) ?? []) {
      if (!localTabs.has(above(a.address)?.tab)) addAgent(a.address, byAddress.get(a.address), a, 0);
    }
  }

  let firstTerm = entries.length > 0;
  for (const c of tabs) {
    const mine = panesByTab.get(c.id) ?? [];
    for (const p of mine) {
      if (!p.terminal || byAgent.has(p.terminal)) continue;
      entries.push({
        kind: "terminal", id: `space-term-${p.pane}`, pane: p.pane, address: p.terminal,
        depth: 0, label: mine.length === 1 && c.named ? c.name : name(p), program: programOf(p),
        here: Boolean(f?.pane ? p.pane === f.pane : f?.terminal === p.terminal), firstInGroup: firstTerm,
      });
      firstTerm = false;
    }
  }
  return entries;
}
