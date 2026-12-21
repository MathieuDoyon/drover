# Needs you

`drover-needs`. A page that lists only what waits on you now: a card whose agent asks in its terminal, an In-progress card whose agent is gone, and a wakeup that failed or expired in the last 24 hours. The Blocked column and Review are not counted (the Tasks panel shows them in their own groups). Oldest first, all projects, no filters.

## Open it

The default `drover` layout no longer carries this page (it is redundant with the [t3 inbox](t3-inbox.md)); the mod stays installed for a compatibility layout that has a `drover-needs` block, where `Needs you N` in [the switch](switch.md) opens it. Only inside a layout block (`place: none`).

## What you see

A header `Needs you` with the count, then one row per card: the title and a line with the reason (`Agent asks: open its terminal`, `Agent <t…> is gone`, or for a wakeup `Wakeup delivery failed` (it may have arrived) / `Wakeup didn't start`), the id, the project and the machine for a remote card. When nothing waits for you the page says `Nothing needs you`.

## How it behaves

- A row click shows Room + Tasks again, then focuses the card's live agent; a card with no live agent opens its editor; a wakeup row opens the Wakeups screen, where you re-schedule or delete it (the row leaves when you do, or after 24 hours). A remote card never waits on you here: its agent is not a terminal of this machine.
- The cards are the `Needs you` group of the Tasks panel with no filter, plus the failed wakeups, in one list ordered by one time (a card by `created`, a wakeup by when it failed), then key: the count in the header and the switch tab are always the same number. A card is in one group; the order is oldest `created` first, then id.
- The list is derived outside render (when the page starts and every second, because live agent status has no event) and render only reads it.

## Settings

| Setting | Meaning |
| --- | --- |
| `(none)` | No `enabled` switch. |

## Data it reads and writes

Reads `drover.tasks`, `drover.projects`, `drover.runs`, the remote boards cache and the live agents and terminals. Writes nothing. It keeps the remote boards fresh itself (a mod starts the first time it shows).

## Needs

`drover-switch` for the navigation; a layout with a hidden `drover-needs` block beside the `drover-room` and `drover-tasks` blocks (the pre-T-MXWC4G0Q985 default `drover` layout is the reference shape).

Works alone: Only useful inside a layout that carries its block.

## Limits

Herdr has no tab or sidebar badge API (only the Dock icon text), so the count lives in the switch tab of a compatibility layout, and on the Dock icon (see [Tabs](tabs.md)). Whether the layout shows and hides the pages as designed needs a native check after install.

Remote cards never count here: their agent is cleared on load, and a remote agent that asks is not observable from this machine. The page also delivers due wakeups itself (every 15 seconds), so a failed or expired one shows even when no other Drover view is open.

## Rebuild it

[`RECIPE.md`](../../mods/drover-needs/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
