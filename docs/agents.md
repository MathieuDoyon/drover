# Agents and the herd

In Drover the herd is your tasks, and each squad is a **drive**: one task, one trail, one leader. An agent is a command (`claude …`, `codex …`) with a soul (a Markdown file describing who it is and how it works).

## Factories: no built-in herd

Drover ships **zero built-in agents, squads, or souls** and imports nothing at install or start. Every agent, squad and soul in your profile is user data: written by you, or copied in after you review a factory. You can use the public starter factory, or **build and host your own squad factory** in a repository hosted on GitHub (`github.com`) or GitLab (`gitlab.com`), public or private.

On a profile that has never saved agents or squads and has no factory URL, the Squads screen shows a first-run panel prefilled with the public starter factory suggestion. Paste your own factory URL there, or keep the suggestion. **Check and review** checks the address, saves it only when a factory is found, and opens the import dry run. Nothing is imported or started until you review the plan and click **Import**. **Not now** writes nothing and hides the panel for that Squads view; because a cancellation is not saved, a still-fresh profile asks again the next time the screen is opened. A saved herd (even a deliberately empty one) is user data and is never replaced or prompted over.

To set or change the factory later, open left nav → `Drover` → **Squads & factory**, enter the **Factory URL**, and press **Check**. Accepted links are HTTPS `github.com` or `gitlab.com` repository links, or `/tree/` links to a branch and optional folder. When more than one branch/folder reading exists on the remote, Drover asks you to choose; nothing is guessed. A private repository uses your existing Git credential helper after the remote challenges git; never put a token in the URL. Refreshing the factory later never changes the copies you already imported: it only updates the catalog comparison.

**Review import** is a dry run: nothing is written until you click the button, and nothing is started. The top shows one line (source and short commit; the full commit is in **Details**) and one safety line: commands run only when an agent starts, and the instructions are untrusted text, so read them. Then the rows:

- **One row per agent.** An agent's instructions (its soul file) belong to its row. The shared rules file (`_herd.md`) is its own **Shared rules** row, read by every agent; it is never shown as an agent. Squads get one row each when new or different. What is identical collapses into one "up to date" line.
- **States.** *New agent*, *Instructions missing* (you have the agent but not its instructions file), *Update available* (the row says what changes: command, instructions, or both), *Blocked* (with the reason: a secret-looking value, an unavailable agent). A blocked row stops the whole plan.
- **Checkboxes.** Ticked by default: missing instructions, missing shared rules, new agents and new squads. Not ticked: any change to something you already have. **Update all** ticks every update. An agent with missing instructions *and* a command change shows two separate boxes, so repairing the instructions never forces a command change.
- **What comes along.** Ticking an agent brings its instructions file; ticking a squad brings the agents it needs that you do not have (their boxes show "brought by squad …" and cannot be cleared on their own). When several agents use the same instructions file, it is written once and the row says which other ticked row brings it. If an agent needs an acknowledgement (it has saved environment values, or the factory has no instructions for it), the tick is not in its row: it is a checkbox in the fixed footer, directly above the buttons, one per agent and kind (for example "Inspector: keep GH_CONFIG_DIR with the new command", variable names only, never a value). The button stays off until you tick each one, and the reason beside the button points at them. A ticked confirmation stays there while its row is ticked, so you can undo it, and goes away when the row is unticked. With many of them the footer area scrolls on its own. **Update all** never ticks a confirmation.
- **Update** replaces the agent's command **and** its instructions file with the factory's. It does not touch your Extra instructions or your environment values. The row warns that your own edits to that instructions file would be lost and names the other local agents that use the same file; **Compare** shows both sides. The file is written only while it still holds exactly the text that was previewed: if it changed since, nothing is written and the new plan is shown. A failure after a file was replaced puts the previous text back, but only if the file still holds what this import wrote; otherwise it is left as it is and named. The same applies to **Shared rules**, which affect every agent.
- **The button** says what it will do ("Restore 11, add 1, update 2"). When it is off, the reason is next to it in the fixed footer, never only at the end of the list: offline, a blocked row, an acknowledgement to tick, or nothing ticked.

A missing instructions file is created; an existing one is replaced only when you tick its **Update**. The confirm is bound to the exact plan shown: if the factory, your herd or an instructions file changed since, nothing is written and you see the new plan.

## The starter factory

The public starter factory contains these agents and squads. It is a starting point you can fork, copy or replace, not a catalog you are tied to. ▶ on any imported agent or squad starts it with no task.

| Agent | Soul | Command | Job |
| --- | --- | --- | --- |
| Drover | `drover.md` | Claude Opus, high effort | Coordinator: plans a group of tasks, starts drives with `drover start`, watches, unblocks, reports. Writes no product code |
| Trail Boss | `trail-boss.md` | Claude Sonnet | Leads a Cattle Drive: plan, relay, run the checks, gate the review, babysit the PR |
| Wrangler | `wrangler.md` | Claude Sonnet | Writes the code, test first. Leads a Stray Roundup |
| Wrangler 2 | `wrangler.md` | Codex (gpt-6.2-sol, medium) | A second Wrangler on another model: a rival lane in an arena, or a swap-in |
| Inspector | `inspector.md` | Codex | Reviews code or plans. Never edits |
| Scout | `scout.md` | Claude Sonnet | Leads a Scouting Party: turns a task that is not ready into ready tasks |
| PM, Architect, QA, Security, Writer | `pm.md`, `architect.md`, `qa.md`, `security.md`, `writer.md` | Claude / Codex | The Scoping squad |
| Claude, Codex | (none) | `claude`, `codex --no-daemon` | Plain agents for ad-hoc work |

The factory is the only source of the starter souls. A factory import writes their text, including `_herd.md` (the rules shared by all of them: `hc`, messages, STATUS lines, wakeups, hard rules such as no push without permission), into `~/.config/drover-herdr/souls/`; files already there are never overwritten.

| Squad (drive) | Leader + members | For |
| --- | --- | --- |
| Cattle Drive | Trail Boss + Wrangler + Inspector | A feature that ends in a PR (use a worktree) |
| Stray Roundup | Wrangler + Inspector | A small fix |
| Scouting Party | Scout + Inspector (plan critic) | Turn an idea into ready tasks |
| Scoping | PM + Architect, QA, Security, Writer, Scout | Scope a larger piece of work |
| Dev + Reviewer | Claude + Codex reviewer | A quick dev and review pair |

Edit or add agents and squads in the Squads screen. The factory bar shows the saved catalog, its stale state and whether an update is available; **Review import** opens the same dry run (one row per agent; see [Build and host your own squad factory](#build-and-host-your-own-squad-factory)). Profiles are versioned on save. Agent environment variables are masked: their values go to a private file, never into shared state.

## Build and host your own squad factory

A squad factory is a folder of strict Markdown files rooted at `factory.md` that you own and host in git. It can sit at a repository root or in a subfolder:

```text
factory.md             # factory name and description
agents/<id>.md          # one agent per file; a soul-owning agent carries that soul text as the body
agents/_herd.md         # optional shared rules for the souls
squads/<id>.md          # one squad per file: leader and members in frontmatter
```

The layout uses `factory.md`, `agents/<id>.md`, optional `agents/_herd.md` and `squads/<id>.md`. Agent frontmatter carries `schema_version`, `id`, `name`, `role`, `command`, `version`, an optional `soul` reference and optional `coordinator: true`. Squad frontmatter carries `schema_version`, `id`, `name`, `leader`, `version` and `members` (`agent` plus `role`). A soul has no standalone file: its text is the body of the agent file whose id names it, and other agents reference it with `soul`. Agent and squad definitions are both `.md` files; a factory has no squad JSON files. The parser accepts only its strict schema and treats launch commands and soul text as untrusted until you review them.

A factory carries no **Extra instructions** field: put standing behavior in the soul text instead. A factory import never reads or overwrites the local extra instructions of an existing agent; a newly imported agent starts with them empty.

Bootstrap the folder from the herd already saved in Drover:

```sh
drover agents export --factory <dir>
```

The export needs `node` and writes every saved agent and squad definition, with the soul texts, as the tree above. It writes only to a new folder, an empty folder or a valid earlier export that the importer parses with nothing left over; anything else is refused untouched, and the new tree is swapped in whole. It refuses an agent whose soul is owned by an agent outside the export, blocks on a detected secret or on a home path that is not yours, and rewrites your own home folder as `~`. The export contains the whole saved herd, including soul texts, and its secret scan is best effort: read every generated file before publishing. There is no `--defaults` or hidden substitute: the export always comes from your saved herd. Before publishing, edit `factory.md` so its name and description describe your herd, keeping the strict frontmatter shape.

Then host it:

1. Commit and push the reviewed factory folder to a repository on GitHub (`github.com`) or GitLab (`gitlab.com`), public or private.
2. Copy its repository or folder link. Examples: `https://github.com/<owner>/<repo>`, `https://github.com/<owner>/<repo>/tree/<branch>/<folder>`, `https://gitlab.com/<group>/<repo>`, or `https://gitlab.com/<group>/<repo>/-/tree/<branch>/<folder>`.
3. In Drover, paste the link in the first-run prompt or in left nav → `Drover` → **Squads & factory** → **Factory URL**, then press **Check**.
4. Open **Squads** → **Review import**, read the rows (one per agent; **Details** hold the full command and the untrusted instructions text), and click the button only when you want those local copies.

A private repository uses your existing Git credential helper after the remote challenges git; never put a token in the URL. Refreshing the factory later never changes the copies you already imported: it only updates the catalog comparison, and **Review import** shows what would be added. Rows that already exist and differ are kept unchanged by default; during **Review import**, you can explicitly pick **Update** (or **Update all differing agents**) to replace an agent's command and metadata from the factory after reviewing the full new command (local Extra instructions and environment variables stay preserved, with an explicit acknowledgement when an agent has environment variables; local soul files are never overwritten).

## The Main coordinator

A herd can have **at most one Main coordinator**. In a factory, mark its agent with `coordinator: true` in the frontmatter of `agents/<id>.md`. In the Squads screen, open the agent and use the **Main coordinator** toggle in Edit Agent. Marking one agent clears the mark from the others. A factory with more than one marked agent is invalid, and an import that would leave a second Main coordinator is refused.

Resolution is explicit first, then compatibility fallback:

1. the one agent marked `coordinator: true`;
2. otherwise the agent whose `id === "drover"`;
3. otherwise no Main coordinator.

The Main coordinator is the agent Projects opens for a project and the agent cards can report to. The interface uses its display name rather than assuming Drover: **Open <Name>** starts it from Projects, **Go to <Name>** focuses the live project coordinator, and the Start picker shows **Report to <Name>**. On the legacy fallback the Edit Agent toggle explains that the role is inherited from `id === "drover"`; mark another agent to move it.

## Share a herd and move it to a new machine

Squads → **Export…** and **Import…**, or `drover agents export` and `drover agents import`, move a herd as one JSON file. To move the soul texts and host a reusable catalog, use a factory as above. A short walk-through: [Share a herd](guides/share-a-herd.md).

**What is exported** (one file, `drover-herdr-agents-<date>.json`): for each agent its `id`, `name`, `soul` (a name), `command` (harness, model and effort), `instructions` and Main coordinator marker; for each squad its leader and members with roles. A squad brings its agents.

**What is never exported:**

- Environment values and names. The file only says how many variables an agent needs; re-add them on the new machine.
- Soul text. See the limit below.
- Run history, tasks, projects, wakeups, notes.
- Your home folder, where it can be rewritten: a standalone path in a command is written as `~`. Other home paths (for example inside `--config=/home/you/x.json`, or in instructions) can stay in the file with a warning. Read the JSON before you share it.

A machine with no saved herd, a malformed saved herd or a deliberately empty herd has no hidden defaults: the CLI export fails instead of exporting a substitute.

**Secrets block the export.** The scan looks at `command`, `instructions`, `name` and roles for token, key and private-key shapes (plus `--api-key`/`--token` flags, `AKIA…` and long `Bearer` values). A hit shows the agent, field and rule, never the value, and no file is made: edit the agent and export again. The scan is best effort, so read the text before you share it. Import runs the same scan on a friend's file and blocks only the rows that hit.

**Soul limitation of the JSON file.** In a JSON export a soul travels as a name plus a hash, not its text. (A factory import is different: the soul text is in the factory files, is shown as untrusted text in the dry run, and replaces a saved soul only when you tick that agent's **Update**.) The soul files are the runtime files on each machine (`~/.config/drover-herdr/souls/`). On import, a soul name you do not have becomes "no soul" (only the instructions apply, and you must tick the warning). A soul with the same name but different text keeps your file and shows a warning. So an export means same agents, same commands, same instructions, not the same soul text.

**Import merges, it never replaces.** The preview lists `add`, `skip` (identical), `copy` (new id `<id>-2`) or `overwrite` per row, and nothing is written until Apply. A clash defaults to keep yours. An overwrite of an agent that has an environment needs a tick, and an id that already has an orphan environment file blocks the row. Added and copied agents start with no environment. An overwrite keeps the agent's existing environment, so the imported command and instructions run with it. The preview shows every command in full: an imported agent runs it on your machine, so read it first.

**CLI.** `drover agents import <file>` is a dry run that prints the plan and a token. `--confirm <token>` applies it, only if the file and your herd are unchanged. The CLI adds, skips and keeps yours; copy and overwrite are in the Squads screen. It needs Drover mods with protocol 4.

**`queued` is not restored.** When no Tasks, Needs you, Board or Wakeups mod is open (a headless machine), an import answers `queued:` and applies later, when a mod opens, and not at all after 1 hour or if the herd changed. Check `drover squads` before you call it done.

**A headless machine** (for example a Linux box over `hc`): see [Headless machine over hc](guides/share-a-herd.md#headless-machine-over-hc). Set the machine up first: [Remote machines](guides/remote-machines.md).

## The `drover` command-line tool

`~/.config/herdr-app/mods/drover-tasks/bin/drover` (no arguments prints help):

| Command | Does |
| --- | --- |
| `tasks [tag\|column] [--project <id\|name>]`, `task <T-…>` | List tasks, show one |
| `projects`, `squads`, `next` | List projects, squads and agents; show free slots and Ready cards (queue mode, off by default for each project) |
| `queue on\|off <project>` | The owner's switch for a project's queue mode. Drover > Config > "Queue on for new projects" sets it for projects made later. An agent cannot run it |
| `add "<title>" [--desc …] [--tag …] [--column …] [--priority P0-P3] [--project …] [--parent <T-…>]` | Create a task |
| `move <T-…> <backlog\|ready\|in-progress\|review\|blocked\|done>` | Move a card (an agent never moves to done). The names are the Board's column names; the old `todo` and `doing` still work as input |
| `note <T-…> [--kind decision\|log\|blocker\|pr\|handoff\|review] "<text>"`, `edit`, `link`, `archive`, `task-project` | Notes and edits |
| `project add "<name>" --repo <abs path> [--branch <b>] [--folder <abs path>]…` | Create a project (for a headless Drover); same request again answers `exists` |
| `start <T-…\|-> <squad\|agent> [--worktree]` | Open a squad on a task; its leader reports to `$HC_TERMINAL_ID`. A worktree run opens as tabs in the parent/project space, not as a per-task space |
| `release-handoff <T-…> --repo <abs path> --pr <n> --sha <hex> --merged-at <iso> --state merged` | After a merge: one release child card and one start of the project's `release_squad`; a replay makes no second one; protocol 6; see [Projects](mods/projects.md#release-squad) |
| `agents export [--out <file>] [--agent <id>]… [--squad <id>]…`, `agents export --factory <dir>`, `agents import <file> [--confirm <token>]` | Export or import the herd (import is a dry run until `--confirm`; protocol 4); `--factory` writes the hostable factory folder |
| `config`, `config max-parallel [<n>]` | List, show or set the parallel-runs limit (1-10); the owner's call, see [Runs](mods/runs.md#parallel-runs); protocol 5 |
| `wake <t\|T-…> <when> "<msg>"`, `wake … every <30m\|2h\|1d> "<msg>"`, `wakes`, `wake off\|on\|rm <W-…>` | Wakeups |

Reads come from `shared.json`. Writes go to `<home>/data/drover-inbox`; an open Tasks, Needs you, Board or Wakeups mod applies them (otherwise: `queued`).

## The work folder

Where agents write plans, scouts, reviews and lane logs. Drover Config → General → Work folder: `project` (default, `~/.config/drover-herdr/work/<project id>/`) or `repo` (`<repo>/.drover/`). Every launch prompt carries the resolved absolute path, and the souls use it. A folder outside the repo is created with mode 0700. Existing `.drover` files are never moved automatically: in `project` mode use the "Move existing .drover files here" button, or by hand:

```sh
~/.config/herdr-app/mods/drover-agents/bin/drover-workfolder move <repo>/.drover ~/.config/drover-herdr/work/<project id>
```

It never overwrites and lists the names that already exist.

## Lane log

Each card has `<work folder>/lane-<T-id>.md`. `drover-agents/bin/drover-lane log <lane file> <EVENT> --who <role> [text]` appends one timed line (the helper takes the time, under `flock`, append only); the Trail Boss, Wrangler and Inspector log through it, and Drover logs the owner and chain events.
`drover-lane report <lane file> [--json]` gives the per-phase minutes of each PR cycle (build, owner wait, PR to merge, merge to done, start to done) and the busy time per member. Events and format: `factory/agents/_herd.md`, "Lane log timing".

## Lessons writer

`drover-agents/bin/drover-lessons <verb> <scope>` is the only writer of the lessons files (format: `mods/_lib/lessons.js`). Scope is exactly one of `--org <slug> [--kind lessons|workflows|squads]` (`orgs/<slug>/<kind>.md`), `--project <id>` (`projects/<id>/lessons.md`) or `--agent <id>` (`agents/<id>.lessons.md`) under `~/.config/drover-herdr` (`--config <abs dir>` overrides it). It opens no other file.

| Verb | What it does |
|---|---|
| `check` | Validates a candidate (format, secret scan, duplicate title when a scope is given). Writes nothing |
| `add [--source <id>]` | Appends a new entry; prints its id and token |
| `edit <id> --expect <token>` | Replaces the text, keeps id, added and source, clears `confirmed` |
| `rm <id> --expect <token>` | Removes the entry |
| `confirm <id> --expect <token>` | Sets `confirmed` to today (refused on an undated entry) |
| `list [--full]`, `stale [--days N]` | Entries with their tokens; the entries not confirmed (else added) for N days (default 90), or undated |

Guarantees: the text comes on stdin (4096 bytes at most) or from a private `--text-file`, never argv, and is never printed. A refusal names the rule, never the value. Writes hold an `flock`, replace the file atomically and keep the old one as `.<file>.prev`; dirs are 0700 and files 0600; a symlink or a hardlink anywhere is refused. `--expect` is the SHA-256 of the entry as the owner saw it (`list` prints it): if the entry changed or is gone, the writer exits 2 with `stale: re-review` and changes nothing. Dedup refuses an exact normalised-title duplicate. The secret scan fails closed on token prefixes, `Bearer`, JWTs, key blocks, credentials or query strings in URLs, long hex or base64 runs, emails, code fences, more than 3 body lines and more than 400 characters. **A scan cannot prove an entry is clean**: the owner reads the exact text before anything is added. Lessons are never part of the herd export.

## Optional: an agent with its own GitHub account

See the [agent identity guide](guides/agent-identity.md) (for example a reviewer that approves PRs). You run it yourself; no agent handles the token.
