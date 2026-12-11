# Nav

`drover-nav`. The 64px left rail of the `drover` layout. It replaces the `Drover ▾` menu: one icon and label for each place you go, Settings and a clock. The Needs count is not here: the right column has its own `Needs you` page and switch.

## Open it

Always shown at the left edge of the `drover` layout. Todos and Reader are not items: open them from Cmd+K.

## What you see

From the top: `Work`, `Runs`, `Sources`, `Projects`, `Wakeups`. At the bottom: `Squads`, `Settings` and the time. The item of the active tab is highlighted. A dimmed item is off in Drover Config.

| Item | Opens |
| --- | --- |
| Work | a tab `Work`: the Board alone (Tasks stays in the right sidebar) |
| Runs | a tab `Runs`: the Runs screen alone |
| Sources | a tab `Sources`: Jira with GitHub on the right |
| Projects, Wakeups | their screen as a tab |
| Squads (bottom, above Settings) | a tab `Squads`: the Agents screen alone. Glyph `🏭` |
| Settings | the Drover Config dialog |

A tab that already shows the screen is selected, not opened twice. For `Sources` the tab must show both screens; a tab with only one of them is not reused and the full tab opens. `Runs` and `Squads` are one screen each: a tab that shows only `drover-runs` highlights `Runs`, a tab that shows only `drover-agents` highlights `Squads`.

## How it behaves

- The active item is read on each render from the focused pane of the active tab (with no focused pane there, the first item that shows one of its screens); an unknown tab (a terminal) highlights none. The nav keeps no state.
- `Sources` needs both of its screens on; `Work` needs the Board only, `Runs` needs `drover-runs` only and `Squads` needs `drover-agents` only (one off never dims the other). A screen that is off, or whose settings still load, gives a dimmed item that does nothing.
- A focus change or the clock tick never opens a screen, starts an agent or answers an ask. The nav reads no cards and runs no cache.
- Keyboard: Tab reaches each enabled item in order; Enter or Space opens it. A dimmed item is skipped.
- The strip under the traffic lights drags the window.
- To split a pane, use the pane header buttons or the Herdr pane menu (they split a terminal). To put a Drover screen in a split, open it from Cmd+K, or use Sources.

## Settings

| Setting | Meaning |
| --- | --- |
| `(none)` | No `enabled` switch. |

## Data it reads and writes

Reads the Herdr spaces and panes and each screen's `enabled`. Writes nothing. The Dock badge is written by [Tabs](tabs.md) only.

## Needs

The screens its items open (`drover-board`, `drover-agents`, `drover-runs`, `drover-jira`, `drover-github`, `drover-projects`, `drover-wakeups`, `drover-config`).

Works alone: Only useful inside the `drover` layout.

## Limits

A `~/.config/herdr-app/layouts/drover.json` that is a real file (not the `install.sh` link) does not follow the repo: without the `nav` block there is no rail. `drover doctor` prints a `WARN  layout-nav` line for it; update the file or relink it.

Icons are text glyphs. Traffic-light clearance and the narrow and wide window sizes need a native check.

## Rebuild it

[`RECIPE.md`](../../mods/drover-nav/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
