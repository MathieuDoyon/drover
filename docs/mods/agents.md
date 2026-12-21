# Agents & Squads

`drover-agents`. Your agents (a command plus a soul and instructions) and squads (a leader and members with roles), factory review/import, and the Start picker with its optional git worktree and report-to-Main-coordinator choices.

![Agents & Squads](../../mods/drover-agents/preview.png)

## Open it

`herdr-app do tab.new --name Squads --mod drover-agents`, or left nav → `Squads` (the bottom item, above Drover).

## What the page shows

A header (`Squads`, a `Squads · N | Agents · M` switch, `+ New squad` or `+ New agent` for the tab you are on, the Drover sidebar button) and a table. Squads: Squad | Leader | Members | Status | Source | Team (the names), with the version and `▶ Start` on each row. Agents: Agent | Command (soul, instructions, env count), with the version and `▶ Start`. Click a row to edit it. Edit Agent has a **Main coordinator** toggle; at most one agent can hold the role, with the agent whose id is `drover` as the compatibility fallback. Above the table: where `▶ Start` opens (Space folder or a project), Export and Import. The factory bar shows the saved factory, stale/update state, Refresh and Review import.

On a profile that never saved a herd and has no factory URL, a first-run panel asks for the factory address, prefilled with the public starter factory suggestion. Paste a custom github.com or gitlab.com factory URL instead; Check and review saves a found address and opens the dry run. Not now writes nothing and hides the panel only for that screen instance. There is no Add default herd button and no silent seed. The factory URL can also be changed in Drover Config → **Squads & factory**.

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
