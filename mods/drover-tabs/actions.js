// TR2-small (T-MXTPTXQKTFR): pure helpers for per-space saved actions and the Review dock command.
// No herdr import: node --test runs this file directly.
import { DROVER, PANEL, PANEL_STACK } from "./dock.js";

export const ACTIONS_KEY = "drover.space_actions";
const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_NAME = 80;
const MAX_CMD = 1000;
const MAX_ACTIONS = 30;

export function spaceKey(space) {
  if (!space || typeof space !== "object") return null;
  const folder = typeof space.folder === "string" ? space.folder.trim() : "";
  if (folder) return space.machine ? `${space.machine}:${folder}` : folder;
  const id = typeof space.id === "string" ? space.id.trim() : "";
  return id ? `id:${id}` : null;
}

export function validateAction(name, command) {
  if (typeof name !== "string" || typeof command !== "string") return { ok: false, error: "Name and command must be text" };
  const n = name.trim(), c = command.trim();
  if (!n) return { ok: false, error: "Name cannot be empty" };
  if (!c) return { ok: false, error: "Command cannot be empty" };
  if (CONTROL.test(n) || CONTROL.test(c)) return { ok: false, error: "No control characters or line breaks" };
  if (n.length > MAX_NAME) return { ok: false, error: `Name must be at most ${MAX_NAME} characters` };
  if (c.length > MAX_CMD) return { ok: false, error: `Command must be at most ${MAX_CMD} characters` };
  return { ok: true, value: { name: n, command: c } };
}

export function actionsFor(store, space) {
  const key = spaceKey(space);
  if (!key || !store || typeof store !== "object" || !Object.hasOwn(store, key)) return [];
  const raw = store[key];
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const v = validateAction(item.name, item.command);
    if (!v.ok) continue;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `act-${i}`;
    out.push({ id, name: v.value.name, command: v.value.command });
  }
  return out;
}

const defaultId = () => `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function addAction(store, space, { name, command }, makeId = defaultId) {
  const key = spaceKey(space);
  if (!key) return { ok: false, error: "No active space" };
  const v = validateAction(name, command);
  if (!v.ok) return v;
  const base = store && typeof store === "object" ? { ...store } : {};
  const list = actionsFor(base, space);
  if (list.length >= MAX_ACTIONS) return { ok: false, error: `At most ${MAX_ACTIONS} actions per space` };
  const action = { id: String(makeId()), name: v.value.name, command: v.value.command };
  Object.defineProperty(base, key, { value: [...list, action], enumerable: true, writable: true, configurable: true });
  return { ok: true, store: base, action };
}

export function removeAction(store, space, id) {
  const key = spaceKey(space);
  const base = store && typeof store === "object" ? { ...store } : {};
  if (!key || !Object.hasOwn(base, key)) return base;
  const next = actionsFor(base, space).filter((a) => a.id !== id);
  if (next.length) base[key] = next; else delete base[key];
  return base;
}

export function actionTabArgs(space, action) {
  return {
    name: action.name,
    ...(space?.id ? { space: space.id } : {}),
    ...(space?.folder ? { folder: space.folder } : {}),
    argv: ["sh", "-c", action.command],
  };
}

export function reviewCommands({ drover, panel, rightColumn = true, hasGit = false }) {
  if (!rightColumn || !hasGit) return [];
  return [
    ...(drover ? [["layout.hide", { id: DROVER }]] : []),
    ["layout.select", { stack: PANEL_STACK, child: "changes" }],
    ...(panel ? [] : [["layout.show", { id: PANEL }]]),
  ];
}
