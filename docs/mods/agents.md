# Agents & Squads

`drover-agents`. Your agents (a command plus a soul and instructions) and squads (a leader and members with roles), factory review/import, and the Start picker with its optional git worktree and report-to-Main-coordinator choices.

![Agents & Squads](../../mods/drover-agents/preview.png)

## Open it

`herdr-app do tab.new --name Squads --mod drover-agents`, or left nav → `Squads` (the bottom item, above Drover).

## What the page shows

A header (`Squads`, a `Squads · N | Agents · M` switch, `+ New squad` or `+ New agent` for the tab you are on, the Drover sidebar button) and a table. Squads: Squad | Leader | Members | Status | Source | Team (the names), with the version and `▶ Start` on each row. Agents: Agent | Command (soul, instructions, env count), with the version and `▶ Start`. Click a row to edit it. Edit Agent has a **Main coordinator** toggle; at most one agent can hold the role, with the agent whose id is `drover` as the compatibility fallback. Above the table: where `▶ Start` opens (Space folder or a project), Export and Import. The factory bar shows the saved factory, stale/update state, Refresh and Review import. **Review import** is a dry run with one row per agent (new, instructions missing, update available, blocked), one **Shared rules** row, one row per new or different squad, checkboxes, **Update all**, and a footer whose button says what it will do and shows the reason beside it when it is off; see [Agents and the herd](../agents.md#build-and-host-your-own-squad-factory).

On a profile that never saved a herd and has no factory URL, a first-run panel asks for the factory address, prefilled with the public starter factory suggestion. Paste a custom github.com or gitlab.com factory URL instead; Check and review saves a found address and opens the dry run. Not now writes nothing and hides the panel only for that screen instance. There is no Add default herd button and no silent seed. The factory URL can also be changed in Drover Config → **Squads & factory**.

## Where a worktree run opens

**Own git worktree** does not make a separate space for each task. The run opens as tabs in the parent space: the reporting coordinator's space when one is chosen, else the project's existing space (found through its live project coordinator, the project name — space names are capped at 40 characters and the truncated form matches — the still-present recorded parent space of an earlier worktree run of the project even when renamed (incidental placement — a non-worktree run's focused space or a pre-feature per-task space — never counts), or a space folder or terminal inside the project repo), else the focused space. Only local spaces count: a matching space of another machine is never a parent for a local worktree. Only when no parent or project space exists does Drover make one, named after the project; later worktree runs of that project join it, including overlapping starts — the second start waits for the first creation and joins it instead of doubling the space. A task without a project uses the focused space, then its old task-named fallback. Resume reuses the parent/project space while it exists and makes a project-named replacement when it is gone (task-named when there is no project).

## Settings

Change them in Drover Config (see [Configuration](../configuration.md)).

| Setting | Meaning |
| --- | --- |
| `enabled` | Drover Config → `enabled` (on by default). Off hides the screen and blanks it; the data and the `drover` CLI stay. |
| `default_squad` | Empty. A squad id the Start picker selects when nothing was used before; empty means the picker asks. |
| `default_worktree` | Off. Start the picker with Own git worktree ticked. |
| `default_report` | Off. Start the picker with Report to Main coordinator ticked (needs a running coordinator). The picker label uses the coordinator's name: **Report to <Name>**. |

## Data it reads and writes

Reads and writes `drover.agents` (profiles and squads, versioned on save) and `drover.agents.last`; reads `drover.projects`. Agent environment values are written to a private file; shared state keeps only the names.

## Needs

`hc` and the agent CLIs you configure (`claude`, `codex`). Reads runtime souls from `~/.config/drover-herdr/souls/`.

Works alone: Yes for defining agents. Starting them from a card needs `drover-todos`, Board or Tasks to open the picker.

## Limits

Other screens open this mod's picker as a dialog: without it their ▶ buttons open nothing. The mod ships zero built-in agents, squads, or souls; import or create a herd before starting a soul-bearing agent. See [Agents and the herd](../agents.md).

## Rebuild it

[`RECIPE.md`](../../mods/drover-agents/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
