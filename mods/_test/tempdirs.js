import { chmodSync, lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const made = new Set();

const fixMode = (p) => {
  let st;
  try { st = lstatSync(p); } catch { return; }
  if (!st.isDirectory()) return;
  try { chmodSync(p, 0o700); } catch {}
  let entries = [];
  try { entries = readdirSync(p, { withFileTypes: true }); } catch {}
  for (const e of entries) if (e.isDirectory()) fixMode(join(p, e.name));
};

export const cleanupTemps = () => {
  for (const d of [...made]) {
    made.delete(d);
    try {
      fixMode(d);
      rmSync(d, { recursive: true, force: true });
    } catch {}
  }
};

process.on("exit", cleanupTemps);
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => { try { cleanupTemps(); } finally { process.kill(process.pid, sig); } });

export const trackTemp = (p) => { made.add(p); return p; };
export const tempdir = (prefix = "drover-test-") => trackTemp(mkdtempSync(join(tmpdir(), prefix)));
export const realTempdir = (prefix = "drover-test-") => realpathSync(tempdir(prefix));
