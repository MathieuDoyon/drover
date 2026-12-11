# Drover Tabs

`drover-tabs`. The tab bar of the `drover` layout: capsule tabs with agent status and the Tasks toggle. The screens and presets moved to the [left nav](nav.md).

![Drover Tabs](../../mods/drover-tabs/preview.png)

## Open it

Only through the `drover` layout: `herdr-app do layout.switch '{"name":"drover"}'`.

## Settings

Change them in Drover Config (see [Configuration](../configuration.md)).

| Setting | Meaning |
| --- | --- |
| `(none)` | No `enabled` switch. The `cmd-alt-b` shortcut (section `layout:drover`) toggles the right column; set it in Drover Config → Shortcuts. |

## Data it reads and writes

Reads `drover.runs` and the Herdr spaces and panes; reads the `enabled` of Tasks.

## Needs

The shipped Herdr `menu` and `new-menu` mods.

Works alone: Only useful inside the `drover` layout.

## Limits

The `Drover ▾` menu, the `Agents N` capsule and the needs chip are gone: the [left nav](nav.md) opens the screens; the Needs count is in the `drover-switch` tab and on the Dock icon. The bar's left padding clears the traffic lights only past the nav and the sidebar. Herdr has no tab or sidebar badge API, so the number lives in the `drover-switch` tab and the Dock icon.

**Dock badge.** The same count (all projects, no filter) also shows as the red badge on the macOS Dock icon, hidden at 0 (`setBadge`). The tab bar is the only writer: it sets the badge from its 1 s timer when the count changes (never from render) and clears it when the window closes. The setting `Dock badge` (Drover Config, `drover-tabs.dock_badge`, on by default) turns it off and clears it. Other platforms ignore it. A changed setting default or code needs the Herdr window reopened to load.

## Rebuild it

[`RECIPE.md`](../../mods/drover-tabs/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
