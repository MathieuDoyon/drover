# Nav

`drover-nav`. The 76px left rail of the `drover` layout. It replaces the `Drover ▾` menu: one icon and label for each place you go, Settings and a clock. The Needs count is not here: the right column has its own `Needs you` page and switch.

## Open it

Always shown at the left edge of the `drover` layout. Todos and Reader are not items: open them from Cmd+K.

## What you see

From the top: `Agents` and a separator (Full pages on only), then `Work`, `Runs`, `Sources`, `Projects`, `Wakeups`, `Artifacts` (Full pages on only). At the bottom: `Squads`, `Settings` and the time. With Full pages on the item of the shown page is highlighted; with it off, the item of the active tab. Each item has a Lucide icon above its label. A dimmed item is off in Drover Config.

| Item | Opens |
| --- | --- |
| Work | a tab `Work`: the Board alone (Tasks stays in the right sidebar) |
| Runs | a tab `Runs`: the Runs screen alone |
| Sources | a tab `Sources`: Jira with GitHub on the right |
| Projects, Wakeups | their screen as a tab |
| Squads (bottom, above Settings) | a tab `Squads`: the Agents screen alone |
| Settings | the Drover Config dialog |

The table and the next paragraph describe `Full pages` off (the tab behaviour; see below for the default). A tab that already shows the screen is selected, not opened twice. For `Sources` the tab must show both screens; a tab with only one of them is not reused and the full tab opens. `Runs` and `Squads` are one screen each: a tab that shows only `drover-runs` highlights `Runs`, a tab that shows only `drover-agents` highlights `Squads`.

## How it behaves

- With `Full pages` off, the active item is read on each render from the focused pane of the active tab (with no focused pane there, the first item that shows one of its screens); an unknown tab (a terminal) highlights none. The nav keeps no state.
- `Sources` needs both of its screens on; `Work` needs the Board only, `Runs` needs `drover-runs` only and `Squads` needs `drover-agents` only (one off never dims the other). A screen that is off, or whose settings still load, gives a dimmed item that does nothing.
- A focus change or the clock tick never opens a screen, starts an agent or answers an ask. The nav reads no cards and runs no cache.
- Keyboard: Tab reaches each enabled item in order; Enter or Space opens it. A dimmed item is skipped.
- The strip under the traffic lights drags the window.
- To split a pane, use the pane header buttons or the Herdr pane menu (they split a terminal). To put a Drover screen in a split, open it from Cmd+K, or use Sources.

## Full pages

With `Full pages` on (the default) a click does not open a tab. It shows that screen over the whole center of the window: the tab bar and the terminals give way, the right Drover column stays. The highlight follows the shown child of the `pages` stack, not the active tab. Click the same item again, or `Agents` (the first entry), to go back; the agents and their tabs are exactly as you left them. No workspace gets a new tab. Settings still opens the dialog. Each page is a child of the `pages` stack in `layouts/drover.json` (`page-work`, `page-runs`, `page-sources`, `page-projects`, `page-wakeups`, `page-squads` and `page-artifacts`, the [Artifacts](artifacts.md) page), so a new page needs no layout change beyond its own child. `page-sources` is one page: its `sources-body` stack holds GitHub and Jira, and the switch in the page header (GitHub · n, Jira · n) picks one; the last choice is kept and restored.

With `Hide agent list on pages` on (the default) the left sidebar (spaces and agents) is hidden on entering a page and shown again on leaving it. While the sidebar is hidden, a `List` button stays in the nav except on the Artifacts page. The nav shows the sidebar again at every start, so a restart never leaves it out of reach. Hiding happens once on entering: a sidebar you restore on a page stays shown. `Ctrl+Shift+B` still toggles it by hand.

Switching the active tab, space or agent, also another agent in the same tab, while a page is shown (a shortcut, the restored sidebar, the agent list) also returns to the agents, so a page never covers the terminal you just chose. The settings read the `settings` block of the nav's own `mod.json` as the layer under your override. Until that layer has loaded (a moment after start) the nav neither hides the sidebar nor acts on a click, unless you set both settings yourself.

Turning `Full pages` off returns to the agents at once and goes back to today's tabs (the description above).

## Settings

| Setting | Meaning |
| --- | --- |
| `Full pages` (Drover Config > Interface, `drover-nav.full_pages`, on) | Nav items show a page instead of opening a tab. |
| `Hide agent list on pages` (`drover-nav.hide_agent_list`, on) | Hide the left sidebar while a page is shown. |

## Data it reads and writes

Reads the Herdr spaces and panes and each screen's `enabled`. Selects the header for the live T3-style tabs setting and updates the [Dock badge](tabs.md#limits) whether or not the Agents page is visible.

## Needs

The screens its items open (`drover-board`, `drover-agents`, `drover-runs`, `drover-jira`, `drover-github`, `drover-projects`, `drover-wakeups`, `drover-config`).

Works alone: Only useful inside the `drover` layout.

## Limits

A `~/.config/herdr-app/layouts/drover.json` that is a real file (not the `install.sh` link) does not follow the repo: without the `nav` block there is no rail. `drover doctor` prints a `WARN  layout-nav` line for it; update the file or relink it.

Icons are Lucide svg files (licence in `mods/drover-nav/icons/LICENSE`). Traffic-light clearance and the narrow and wide window sizes need a native check.

## Rebuild it

[`RECIPE.md`](../../mods/drover-nav/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
