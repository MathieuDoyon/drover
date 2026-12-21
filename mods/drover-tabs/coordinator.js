// Canonical copy lives in mods/_lib. Pure: the one resolver for the herd's Main coordinator.
// Precedence: an explicit coordinator:true marker, then the legacy agent id "drover", then none.
export function resolveCoordinator(raw) {
  const agents = Array.isArray(raw) ? raw : Array.isArray(raw?.agents) ? raw.agents : [];
  const bad = agents.filter((a) => a && a.coordinator !== undefined && typeof a.coordinator !== "boolean").map((a) => a.id).filter((id) => typeof id === "string").sort();
  if (bad.length) return { id: null, name: "Main coordinator", agent: null, explicit: false, fallback: false, multiple: [], invalid: bad, reason: "Main coordinator markers must be true or false. Fix the agent profiles in Agents." };
  const marked = agents.filter((a) => a?.coordinator === true);
  if (marked.length > 1) {
    const multiple = marked.map((a) => a.id).filter((id) => typeof id === "string").sort();
    return { id: null, name: "Main coordinator", agent: null, explicit: false, fallback: false, multiple, invalid: [], reason: "More than one agent is marked Main coordinator. Mark only one in Agents." };
  }
  const one = marked[0] ?? agents.find((a) => a?.id === "drover") ?? null;
  if (!one) return { id: null, name: "Main coordinator", agent: null, explicit: false, fallback: false, multiple: [], invalid: [], reason: "No Main coordinator agent is configured. Mark one in Agents." };
  const id = one.id;
  const name = typeof one.name === "string" && one.name.trim() ? one.name.trim() : id;
  return { id, name, agent: one, explicit: marked.length === 1, fallback: marked.length === 0, multiple: [], invalid: [], reason: null };
}

// Identity parameters of the pure run helpers: undefined is their historical drover default (old callers/tests);
// null, a string id, or a resolveCoordinator result is an explicit current answer.
export function coordinatorRef(value) {
  if (value === undefined) return { id: "drover", name: "Drover", fallback: true };
  if (typeof value === "string") return { id: value || null, name: value || "Main coordinator" };
  if (!value || typeof value !== "object") return { id: null, name: "Main coordinator" };
  const id = typeof value.id === "string" && value.id ? value.id : null;
  const name = typeof value.name === "string" && value.name.trim() ? value.name.trim() : id ?? "Main coordinator";
  return { ...value, id, name };
}
