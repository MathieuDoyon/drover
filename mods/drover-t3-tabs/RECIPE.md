# Drover T3 Tabs

## What you see

A project / agent breadcrumb followed by slim, horizontally scrollable tabs on the Agents page.

## How it behaves

- The `drover` layout swaps this header with the capsule bar when **T3-style tabs** changes. Capsules are the default.
- The project opens the space switcher; the agent opens its menu. Both popups hang under their opener and a second click dismisses them.
- The strip contains the viewed agent's helpers and the tabs without agents. Right-click a tab to open the Drover T3 menu.
- Close a tab next to an unread agent without losing its unread marker. The Dock badge stays with the nav rail.
- TR1 right-end controls: actions sheet popup (`part: "actions"`), divider, Drover sidebar clipboard icon, and right-column panel-right icon with exclusive dock settling (`drover-t3-tabs.dock-drover` / `drover-t3-tabs.dock-column`).

## Built from

The Apache-2.0 `herdr-t3` tab mod (see `NOTICE`), in the Agents header stack of `drover.json`. The namespace is `drover-t3-tabs`.

## Watch out

- Preview coming: no preview.png yet
- Use `trigger.js` for popup anchoring and close stamps. Zoom does not write a layout file.

## Companion mods

<!-- companions:begin -->
**Before you finish, check the companion mods.** Drover is 22 `drover-*` mods and one layout that work together. This mod is one of them.

1. List what is installed: `ls <home>/mods | grep '^drover-'` (`<home>` is the Herdr home, `~/.config/herdr-app` by default). Compare it with this list and work out which are missing:
   `drover-agents`, `drover-artifacts`, `drover-board`, `drover-config`, `drover-github`, `drover-jira`, `drover-jump`, `drover-nav`, `drover-needs`, `drover-newtask`, `drover-projects`, `drover-reader`, `drover-room`, `drover-runs`, `drover-switch`, `drover-t3-inbox`, `drover-t3-menu`, `drover-t3-tabs`, `drover-tabs`, `drover-tasks`, `drover-todos`, `drover-wakeups`. Also check `<home>/layouts/drover.json`.
2. Tell the person plainly: "installed X of 22, missing [...]". Count this mod as installed once it is in place. If this is the only one, say so.
3. If any are missing, recommend installing all of them: clone `github.com/MathieuDoyon/drover`, then run `mods/install.sh` (it also links the `drover` layout). Or install them one by one from herdr.dev. Ask before installing anything.
4. Then ask once, in one message: Work folder location (project default or the repo's `.drover/`); enable GitHub (y/n); enable Jira (y/n); a shortcut for the right sidebar (Tasks) (y/n); a shortcut to create a task (y/n). Apply the answers in Drover Config (Work folder, the GitHub and Jira switches). The two shortcuts go into `keys.json` under `layout:drover` (`cmd-alt-b` runs `layout.toggle` for the `drover` column) and `global` (`cmd-shift-c` runs `mod.open:drover-newtask`); Drover Config → Shortcuts writes them. Ask before replacing a key the person already uses.
<!-- companions:end -->

## Done when

Both tab styles can be selected live, both popups open under their controls, and the Dock badge stays correct.
