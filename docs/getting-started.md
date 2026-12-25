# Getting started

After [installing](install.md), switch to the layout: `herdr-app do layout.switch '{"name":"drover"}'` (back: `'{"name":"main"}'`).

## First run

1. Open **Squads** (left nav → `Squads`, the bottom item above Drover). Drover ships **zero built-in agents, squads, or souls**. On a fresh profile the first-run panel asks for a factory URL and is prefilled with the public starter factory suggestion. Paste your own factory URL or keep the suggestion, click **Check and review**, read the dry run, then click **Import** only if you want those agents and squads. Nothing imports by itself; **Not now** writes nothing.
2. Open **Projects** (left nav → `Projects`) and click **New**: a name, one or more git repositories (the first is the default), and the base branch (default `main`).
3. Open the **Board** (left nav → `Work`).

## How to

### Build and host your own squad factory

You can **build and host your own squad factory** instead of using the public starter catalog:

1. Create or import the agents and squads you want in **Squads**.
2. Export them as a factory folder: `drover agents export --factory <dir>`.
3. Edit `factory.md` so its name and description describe your herd. A factory carries soul texts, not per-agent Extra instructions. The export contains the whole saved herd, including soul texts, and its secret scan is best effort: read every generated file before publishing.
4. Commit and push the reviewed folder to a github.com or gitlab.com repository, public or private. It can be the repository root or a subfolder.
5. Point Drover at its URL in the first-run prompt, or later in left nav → `Drover` → **Squads & factory** → **Factory URL** → **Check**. Then open **Squads** → **Review import** (one row per agent, ticked boxes are what the button will do) and import only after reading the rows; **Details** hold the full commands and the untrusted instructions.

Private repositories use your existing Git credential helper; never put a token in the URL. The folder layout, URL forms and update rules are in [Agents and the herd](agents.md#build-and-host-your-own-squad-factory); a shorter walk-through is in [Share a herd](guides/share-a-herd.md#build-and-host-a-squad-factory).

### Create a task

Press the create-task shortcut (below), or `+ New` on the Board or Todos, or type a title in the Tasks panel and press Enter. In the dialog pick a priority, column, tags and a project.

### Start a drive on a task

A drive is one task, one squad, one leader. On the Board (or in the Tasks panel) click ▶ on a card, pick an agent or a squad, tick **Own git worktree** to keep the work in its own branch, and start. The run shows in **Runs**; the leader reports to the Drover or to you. Agents move the card (`drover move`) and write notes on it. Only you move a card to Done. See [Agents and the herd](agents.md).

### Choose where agents write their plans (work folder)

Drover Config → General → **Work folder**:

- `project` (default): `~/.config/drover-herdr/work/<project id>/`, shared by every run of the project so later runs read earlier plans and reviews.
- `repo`: `<repo>/.drover/` (or `<worktree>/.drover/` for a worktree run).

A run without a project uses `work/_free/`. The setting applies to runs started after the change. In `project` mode the dialog offers "Move existing .drover files here" with a confirm step. It never overwrites.

### Turn GitHub or Jira on or off

Each screen has an `enabled` switch in Drover Config (one section per mod). Off dims its item in the left nav and blanks it; no request is made, and your data and the `drover` CLI stay.

- **GitHub** needs `gh auth status` to pass. Add an org or `owner/repo` scope in the screen.
- **Jira** needs the [credential file](guides/jira-setup.md) and your site (Drover Config → Jira site, for example `acme.atlassian.net`). With no site the screen asks for it and makes no request.

To link a card to an issue, use `+ Board` on an issue row, or `drover link <T-…> <issue URL>`, or the Link issue action in the task dialog.

### Keyboard shortcuts

Drover Config → **Shortcuts** writes two keys into your `keys.json`. It never replaces a key you already use: if the combo is taken it refuses and tells you to free it first. It also leaves a `keys.json` that is not valid JSON in the standard 2-space format untouched:

| Action | Default key | Section |
| --- | --- | --- |
| Toggle the right (Tasks) column | `cmd-alt-b` | `layout:drover` |
| Create a task from anywhere | `cmd-shift-c` | `global` |

Board keys (click the board first): arrows select, shift+←/→ move a card, enter edit, `n` new, `s` start.

### Schedule a message to an agent

Wakeups → `+`, or in a terminal `drover wake <terminal|T-…> <when> "<message>"` (`15m`, `14:30`, `"tomorrow 9:00"`) and `drover wake … every 2h "<message>"`. It is delivered only when the agent is idle. See the [Wakeups page](mods/wakeups.md).

### Use the agent CLI

`~/.config/herdr-app/mods/drover-tasks/bin/drover` (no arguments prints help). Started agents get its path in their prompt. An agent in a run says what it is doing with `drover line <T-…> "<text, 40 characters at most>" [--progress n]`: the line shows on the run card and the Tasks row, and goes when the run ends (see [Runs](mods/runs.md#live-line)).
