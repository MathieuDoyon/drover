# Projects

`drover-projects`. The list of projects: a name, its repos (the first is the default), loose folders and the base branch. A task picks a project; starting with a worktree uses the project's default repo.

![Projects](../../mods/drover-projects/preview.png)

## Open it

`herdr-app do tab.new --name Projects --mod drover-projects`, or left nav → `Projects`.

## The Queue switch

Each row has a Queue switch, off by default. It turns that project's queue on or off at once (the header's `queue on in M` follows), the same as `drover queue on|off <project>`: it sets the project's `queue` flag and enables or pauses the Queue wakeup of the project's open Drover. A Drover that has no Queue wakeup is told to create one. Tab reaches the switch; Enter or Space toggles it.

The page also has a `Show: active ×` chip (hides projects with no open card, no active run, queue off and older than a day; click it for all) and the Drover sidebar button.

## Settings

Change them in Drover Config (see [Configuration](../configuration.md)).

| Setting | Meaning |
| --- | --- |
| `enabled` | Drover Config → `enabled` (on by default). Off hides the screen and blanks it; the data and the `drover` CLI stay. |

## Data it reads and writes

Reads and writes `drover.projects`. Runs `git` on each repo path to check it.

## Release squad

A project can name a `release_squad`: the id of one squad of your own local configuration. Absent means no release step. `drover projects` prints it as `release: <id>`.

You set it only in the project dialog, in the "Release squad" dropdown. It lists "None (no release hand-off)" first, then the squads of this machine (Squads screen). You cannot type an id. Pick "None" to clear it. A saved squad that is no longer one of this machine's squads shows as `<id> (missing)` with a note; Save keeps it until you pick another. No CLI command or inbox request sets it: `drover project add` refuses a request that carries it, so an agent cannot pick the release squad. The store still refuses an id that is not a valid squad id.

After a card's PR merges, Drover can hand off to that squad:

```
drover release-handoff <T-parent> --repo <abs path> --pr <n> --sha <hex> --merged-at <iso time> --state merged
```

- It needs protocol 6. An older Drover mod is refused and nothing is sent.
- It makes one child card `Release <repo folder> #<PR>` under the parent, in the same project, and starts the squad on it once. The child keeps the parent, repo, PR, merge SHA and merge time in its description and a durable key `repo#PR@SHA` in its `release` field.
- Drover checks the merge with GitHub itself, and fails closed. It reads the owner and repo from the project repo's own `origin` remote (never from the request or a card) and runs `gh pr view <n> -R <owner/repo> --json state,mergeCommit,mergedAt,baseRefName`. It asks before the child is made and again just before the squad starts. It refuses unless GitHub says `MERGED`, the merge commit equals `--sha`, and the PR went into the project's base branch. A `gh` error, a timeout, no `gh` login, an unreadable answer or an origin that is not a GitHub remote is a refusal. The child records GitHub's merge time, not the one you passed. An already handed-off key answers without asking GitHub.
- The proof must say `merged`, give a PR number, a full merge SHA and a merge time, and name a repo of that project. A pending or closed PR, a missing proof, a repo outside the project or a squad that is not in the local configuration is refused with `error: <reason>` and starts nothing. The same PR with another SHA is refused too.
- It judges again just before the squad starts, so a project, repo or squad removed, or a PR that no longer shows as merged, stops the start. The child then stays saved and the same command can run again.
- The durable key `repo#PR@SHA` is looked up among all cards, whatever their parent: a second parent, or a release card you moved under another parent, finds the existing hand-off (`ok: already handed off by <child>`) and makes nothing. The same PR with another SHA is refused.
- A retry, a restart or a second Drover makes no second child and no second start. The child is saved first. Right before the first process of the squad is created, Drover judges again (project, repo, `release_squad`, base branch, key) and saves a launch `attempt` on the card. A refusal before that point leaves no attempt: run the same command again. After it, `release.started` is set only once the squad launched, and the attempt is cleared.
- If the launch fails after the attempt (a member opened and the leader did not, or Drover stopped before it saved the result), the outcome is unknown and processes may exist. The same command is then refused with `launch result unknown: Needs you, check the run before any retry`. It never opens a second set of terminals, and nothing expires or retries by itself. To resolve it: first check the squad's run and stop any terminal it left; then archive the stuck release card on the Board. An archived card no longer holds the key, so the same command makes a fresh child and a fresh start. Archiving a release that did start keeps its key: only an unfinished (launch-unknown) card is freed, so a started hand-off is never made twice. If you archive without checking, the squad can run twice.
- The card keeps a structured `release.evidence` that only this op writes (card text, notes and `edit` cannot): the GitHub facts it verified (owner/repo, base branch, merge SHA, merge time, check time), `phase: prepare-watch`, `env: none`, the actor (the terminal that asked, or `unknown`; it is a claimed name), `approvals: none`, `checks: unknown`, and the outcome (`started`, `refused` or `launch-unknown`).
- The squad id grants nothing. A card's text never picks the squad, the repo or a command. The squad prepares and watches; a PROD promotion needs your plain word for that exact repo, SHA and environment. Verdicts are `handoff` notes.
- It never moves the parent card or its issue. The parent can go to Done while the release child is pending; only you move it.
- Known limit: a launch that failed halfway is not cleaned up for you. Drover never stops or reuses the terminals of an unknown launch, and there is no command that resolves it: archiving the card is the owner's step.
- This repo's own install and public-sync tail is separate and unchanged.

## Needs

`git`.

Works alone: Yes.

## Limits

Repo paths must be git repositories. ✕ is refused while tasks use the project. Names are unique, case-insensitive.

## Rebuild it

[`RECIPE.md`](../../mods/drover-projects/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
