// Release hand-off decision (pure). After a card's PR merges, a project with a `release_squad` gets one child card and one squad start.
// Everything here is checked against local data (the project, the local config squads, the tasks); card text is never read.
// Key = repo#pr@sha: the same key never makes a second child or a second start.
const SHA_RE = /^[0-9a-f]{40,64}$/;

export const releaseKey = (repo, pr, sha) => `${repo}#${pr}@${sha}`;

const refuse = (reason) => ({ outcome: "refuse", reason });
const goodTime = (v) => typeof v === "string" && v !== "" && !Number.isNaN(Date.parse(v));

// Returns { outcome: "none" | "create" | "start" | "refuse", key?, child?, reason? }.
//   none     no release_squad (legacy chain), or the hand-off is already done for this key
//   create   make the child card, then start the squad
//   start    the child exists and no launch was attempted: start it, make no child
//   refuse   do not act; `reason` says why (the caller shows Needs you)
export function releaseDecision({ project, squads, parent, proof, tasks }) {
  const squad = project?.release_squad;
  if (!squad) return { outcome: "none" };
  if (!proof || typeof proof !== "object") return refuse("no proof of a merge");
  const { repo, pr, sha, state, mergedAt } = proof;
  if (typeof repo !== "string" || !repo || !Number.isSafeInteger(pr) || pr < 1 || typeof sha !== "string" || !SHA_RE.test(sha)) return refuse("proof is invalid: repo, PR number and merge SHA are required");
  if (state !== "merged") return refuse(`PR is ${state === "open" ? "pending (not merged)" : state === "closed" ? "closed without a merge" : "not known to be merged"}`);
  if (!goodTime(mergedAt)) return refuse("proof is invalid: merge time is missing");
  if (!(project.repos ?? []).some((r) => r.path === repo)) return refuse("repo is not one of the project's repos");
  if (!Array.isArray(squads) || !squads.some((s) => s?.id === squad)) return refuse(`squad ${squad} is not in the local configuration`);
  if (!parent || (parent.project ?? null) !== (project.id ?? null)) return refuse("parent card is not in the project");

  const key = releaseKey(repo, pr, sha);
  const prefix = `${repo}#${pr}@`;
  // The durable key is looked up among ALL cards: a parent link is mutable (a second parent, a reparent) and is not part of the identity.
  // An ARCHIVED card frees its key only while its hand-off is unfinished (the owner archives a stuck launch-unknown card after checking its run).
  // A STARTED hand-off keeps its key for good, archived or not.
  const mine = (tasks ?? []).filter((t) => (!t.archived || t.release?.started) && typeof t.release?.key === "string" && t.release.key.startsWith(prefix));
  const same = mine.find((t) => t.release.key === key);
  if (!same && mine.length) return refuse("merge SHA changed since the first hand-off for this PR");
  if (!same) return { outcome: "create", key };
  if ((same.project ?? null) !== (project.id ?? null)) return refuse("the release card for this key is in another project");
  if (same.release.started) return { outcome: "none", key, child: same.id };
  // A launch attempt was recorded and no start was confirmed: processes may exist. Never replay it blindly.
  if (same.release.attempt) return refuse(`launch result unknown for ${same.id}: Needs you, check the run before any retry`);
  return { outcome: "start", key, child: same.id };
}

// owner/repo of a GitHub remote url (https, scp-style ssh, ssh://), or null. A url with credentials, another host or an odd shape is null.
export function githubSlug(url) {
  if (typeof url !== "string") return null;
  const m = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9][\w.-]*)\/([A-Za-z0-9][\w.-]*?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

// GitHub's answer (gh pr view --json state,mergeCommit,mergedAt,baseRefName) is the fact; the caller's proof is a claim.
// Returns { mergedAt } (GitHub's time) or { error }. Anything missing or odd is an error: fail closed.
export function verifyMerge(view, { sha, branch }) {
  if (!view || typeof view !== "object" || Array.isArray(view)) return { error: "GitHub gave no usable answer for the PR" };
  if (view.state !== "MERGED") return { error: `GitHub says the PR is ${typeof view.state === "string" ? view.state.toLowerCase() : "in an unknown state"}, not merged` };
  if (typeof view.mergeCommit?.oid !== "string" || view.mergeCommit.oid.toLowerCase() !== sha) return { error: "merge SHA does not match the one GitHub has for the PR" };
  if (!goodTime(view.mergedAt)) return { error: "GitHub gave no merge time" };
  if (view.baseRefName !== branch) return { error: `PR was not merged into the project's branch ${branch}` };
  return { mergedAt: view.mergedAt, mergeCommit: sha, baseRefName: view.baseRefName };
}
