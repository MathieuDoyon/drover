<p align="center"><img src="docs/assets/readme-header.png" alt="Drover: a rider with a lasso drives a longhorn herd toward a fenced pasture" width="100%"></p>

# Drover

> **drover** (n.) — a person whose job is to move herds of cattle or sheep over long distances to new pasture.

![Drover UI v2 demo: Board, agent workspace, squads and artifacts](docs/assets/drover-demo.gif)

*Drover UI v2 in ten seconds: the Board, an agent workspace with Room and Tasks, the factory-backed Squads screen, and agent artifacts.*

Drover turns [Herdr](https://herdr.dev) into a place where you drive work, not just run terminals. Your **tasks are the herd**; **squads of agents** (Claude Code, Codex) are the drives; the **pasture** is merged, verified work. The name says what it does: it keeps the herd together, keeps it moving, and loses nothing on the way. It is a set of Herdr mods plus `hc`-based orchestration.

## What it is

- A **Board**, a task list and an always-visible **Tasks panel** that tell you what needs you, what is ready for review and what is working.
- **Squads** of agents with souls (Trail Boss, Wrangler, Inspector, Scout…) that take a task from Ready to a reviewed PR, each in its own git worktree if you want.
- **Wakeups, runs, a Room** for the run you are in, and optional read-only **GitHub** and **Jira** sources.

![The Drover Board](docs/assets/screens/board.png)

## The layout

![The Drover agent workspace: T3 tabs, agent sidebar, and the Room and Tasks dock](docs/assets/screens/agents.png)

The `drover` layout adds a left nav (`drover-nav`), T3-style project tabs and a right column with the **Room** above **Tasks**. The agent sidebar keeps live work visible without a separate Needs-you strip. See [the layout](docs/layout.md).

## The mods

21 mods, installed together or one at a time. Each links to its page.

| Mod | Group | What it does |
| --- | --- | --- |
| [`drover-todos`](docs/mods/todos.md) | Work | The full task list, search, and the create/edit dialog every screen uses |
| [`drover-board`](docs/mods/board.md) | Work | Backlog, Ready, In progress, Review, Blocked, Done: drag cards, start an agent with ▶ |
| [`drover-tasks`](docs/mods/tasks.md) | Work | Right-hand attention panel (Needs you, Ready for review, Working, Ready) and the `drover` CLI |
| [`drover-newtask`](docs/mods/newtask.md) | Work | A key that opens the Create task dialog from anywhere |
| [`drover-jump`](docs/mods/jump.md) | Work | A key (off until you turn it on) that jumps to any card, run or project |
| [`drover-projects`](docs/mods/projects.md) | Work | Projects: name, repos, folders and base branch that tasks and runs point at |
| [`drover-agents`](docs/mods/agents.md) | Agents | Agents (command + soul), squads (leader + members), factory import and the Start picker |
| [`drover-runs`](docs/mods/runs.md) | Agents | Every run with its members' live status: Open room, Focus, Stop, Forget |
| [`drover-wakeups`](docs/mods/wakeups.md) | Agents | Scheduled messages to an agent or a task's agent |
| [`drover-artifacts`](docs/mods/artifacts.md) | Agents | The Markdown files agents wrote to the work folder, by project, read-only |
| [`drover-room`](docs/mods/room.md) | Agents | Right panel for the run you are in: issue, PRs, wakeups, squad |
| [`drover-github`](docs/mods/github.md) | Sources | Read-only list of open issues and PRs in the orgs you add (`gh`) |
| [`drover-jira`](docs/mods/jira.md) | Sources | Read-only list of Jira work, filtered with inline tokens built into JQL |
| [`drover-tabs`](docs/mods/tabs.md) | Shell | Tab bar of the `drover` layout: capsule tabs, agent status, the Tasks toggle |
| [`drover-t3-inbox`](docs/mods/t3-inbox.md) | Shell | Optional T3-style agent sidebar replacing native spaces and agents |
| [`drover-t3-tabs`](docs/mods/t3-tabs.md) | Shell | Optional slim tabs and a project / agent breadcrumb |
| [`drover-t3-menu`](docs/mods/t3-menu.md) | Shell | Popups and context menus for T3-style tabs |
| [`drover-nav`](docs/mods/nav.md) | Shell | The left rail of the `drover` layout: Work, Runs, Sources, Projects, Wakeups, Squads, Drover |
| [`drover-needs`](docs/mods/needs.md) | Shell | Compatibility: the Needs you page for a layout that carries its block (out of the default layout, redundant with the t3 inbox) |
| [`drover-switch`](docs/mods/switch.md) | Shell | Compatibility: the Room + Tasks / Needs you page tabs, with the count, for a layout that carries its block |
| [`drover-config`](docs/mods/config.md) | Shell | Drover Config: settings, Work folder and shortcuts in one dialog |

Every mod and the layout also has a `RECIPE.md` (a brief to rebuild it).

## The herd

Drover ships **zero built-in agents, squads, or souls**. The starter factory in this repository is importable data, not a hidden default: a fresh profile can review and import it from the Squads first-run prompt, and nothing is imported automatically.

You are not tied to that catalog. You can **build and host your own squad factory** — custom agents, squads and souls in a github.com or gitlab.com repository, public or private — and point Drover at it from the first-run prompt or left nav → **Drover** → **Squads & factory**. The public starter factory is the `factory/` folder of this repository and is prefilled as the first-run suggestion.

The starter factory contains these agents:

| Agent | Job |
| --- | --- |
| Drover | Coordinator: plans a group of tasks, starts drives, watches, reports. Writes no product code |
| Trail Boss | Leads a Cattle Drive: plan, relay, checks, review gate, PR |
| Wrangler | Writes the code, test first. Leads a Stray Roundup |
| Wrangler 2 | The same job on Codex: a rival lane in an arena |
| Inspector | Reviews code or plans. Never edits |
| Scout | Turns a task that is not ready into ready tasks |

Squads: **Cattle Drive** (Trail Boss + Wrangler + Inspector, a feature that ends in a PR), **Stray Roundup** (Wrangler + Inspector, a small fix), **Scouting Party** (Scout + Inspector, ideas into ready tasks), plus Scoping and Dev + Reviewer. More in [Agents and the herd](docs/agents.md).

![The Squads screen comparing the imported herd with the remote factory](docs/assets/screens/squads.png)

## Work artifacts

Agents write plans, scouting notes, reviews and lane logs to the work folder. The Artifacts screen groups those Markdown files by project and keeps them read-only in the app.

![The Artifacts screen with a folder tree, filter popover and Markdown reader](docs/assets/screens/artifacts.png)

## Install

You need Herdr (`herdr-app` 0.1.15+ and `hc`), Node 22+, git and Claude Code. GitHub CLI, Codex and an Atlassian token are optional.

```sh
git clone https://github.com/MathieuDoyon/drover.git ~/Developer/drover
herdr-app            # open once so ~/.config/herdr-app exists, then keep it open
cd ~/Developer/drover/mods && ./install.sh
herdr-app do layout.switch '{"name":"drover"}'
```

`install.sh` runs no tests, links the 21 `drover-*` mods and the `drover` layout into `~/.config/herdr-app`, and never replaces a real folder. Expect 21 lines `ok   drover-…`. Full runbook: [docs/install.md](docs/install.md).

**Installing a single mod from herdr.dev?** Each mod folder is import-self-contained, but some mods need a companion to be useful (for example New task needs Todos, and the Board needs Todos and Squads). Its recipe checks which other Drover mods you have and suggests installing all of them; what each needs is on its [mod page](docs/README.md#the-mods). Check yourself: `ls ~/.config/herdr-app/mods | grep '^drover-'` (you want 21, plus `layouts/drover.json`).

### First run

Open **Squads**, paste your own factory URL or review the prefilled starter factory dry run and import it if wanted (or create agents yourself), then **Projects** → **New** (name, repo, base branch), then the **Board**. Details in [Getting started](docs/getting-started.md).

## Configure

Everything is in **Drover Config** (left nav → Drover): the work folder (`project` or `repo`), your squad **Factory URL**, a switch per screen, GitHub and Jira defaults, refresh and cap settings, and two keyboard shortcuts. Jira needs a [private credential file](docs/guides/jira-setup.md); an agent can act as [its own GitHub account](docs/guides/agent-identity.md). See [Configuration](docs/configuration.md).

## Docs

[Documentation index](docs/README.md): [install](docs/install.md), [getting started](docs/getting-started.md), [the layout](docs/layout.md), [agents](docs/agents.md), [configuration](docs/configuration.md), [every mod](docs/README.md#the-mods), [guides](docs/README.md#guides) and [development](docs/development.md).

## Development

Node 22. `mods/install.sh` installs and runs no tests; run them with `node --test mods/_lib/*.test.js mods/_test/*.test.js`. Edit the shared library in `mods/_lib` only. See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [docs/development.md](docs/development.md).

## Status

Early and in daily use. Needs Herdr 0.1.15 or later. Tested on macOS; other machines are used through `hc`, see [Remote machines](docs/guides/remote-machines.md). Screens are read-only for Jira and GitHub, and agents never push or merge without your permission.

## License

[MIT](LICENSE).
