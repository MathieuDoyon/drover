# The drover layout

![The drover layout](assets/screens/todos.png)

`mods/_layouts/drover.json` is a Herdr layout: your usual window plus a Drover tab bar and a right column.

```text
+------------+-----------------------------------------+-----------+
| nav | sidebar |  tabs  (drover-tabs, 42px)        |           |
| 76  | 268px   +-----------------------------+-----+  drover   |
| Work| spaces  |                             |panel|  column   |
| Runs| agents  |   main (the active tab)     |(hid)|  300px    |
| Srcs|         |                             |     |  Room     |
| ... |         |                             |     |  Tasks    |
+-----+---------+-----------------------------+-----+-----------+
| status bar (28px)                                                |
+------------------------------------------------------------------+
```

- **Left nav** (`drover-nav`, 76px): `Work` (the Board), `Runs`, `Sources` (Jira | GitHub), `Projects`, `Wakeups`, and at the bottom `Squads` (Agents), `Settings` and the clock. Todos and Reader open from Cmd+K.
- **Tab bar** (`drover-tabs`): capsule tabs with agent status, `+`, and `Tasks`. **T3-style tabs** live-switches the Agents page to [slim tabs](mods/t3-tabs.md) and a project / agent breadcrumb.
- **Right column** (`drover`, 300px): the page switch (`drover-switch`: `Room + Tasks` | `Needs you N`) on top; the Room (the run you are in) above Tasks (what needs you); and the `Needs you` page (`drover-needs`, hidden until you pick it, then Room and Tasks hide). The `Tasks` capsule, or `cmd-alt-b`, shows and hides it.
- **Left sidebar**: Herdr's own spaces and agents lists (`ctrl-shift-b` toggles it; below 160px it becomes a rail). **Agent sidebar** live-swaps them for [`drover-t3-inbox`](mods/t3-inbox.md).
- A hidden 368px `panel` (files and changes) sits between the tab area and the right column: unhide it in `drover.json`.

## Switch

```sh
herdr-app do layout.switch '{"name":"drover"}'   # back: '{"name":"main"}', or ctrl-shift-l
```

`install.sh` links the layout into `~/.config/herdr-app/layouts/drover.json` (only if that is not a real file). The layout needs `drover-nav`, `drover-tabs`, `drover-t3-inbox`, `drover-t3-tabs`, `drover-t3-menu`, `drover-switch`, `drover-needs`, `drover-room` and `drover-tasks`; keep the column id `drover` or the Tasks toggle does nothing.

Rebuild it from [`mods/_layouts/RECIPE.md`](../mods/_layouts/RECIPE.md).
