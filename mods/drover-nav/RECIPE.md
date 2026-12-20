# Drover Nav

The 76px left rail of the `drover` layout: one icon and label for each place you go in Drover, Settings and a clock. It has no Needs count: the right column has its own page and switch.

## What you see

A 76px column on the `chrome` background, first in the window, with the traffic lights over its top 46px (that strip drags the window). Below, from the top: `Agents` (Full pages on only) and a separator, then `Work`, `Runs`, `Sources`, `Projects`, `Wakeups`, `Artifacts` (Full pages on only), and `List` while the left sidebar is hidden. At the bottom: `Squads`, `Settings` and the time as `HH:MM`. Each item is a 62 x 56px pill (radius 12): a 22px Lucide icon (stroke 1.75, files in `icons/`) above an 11px label on a 14px line, 3px apart, with 4px between items. The active item has the raised background and full text; the others are muted (with Full pages on the active item is the shown page, with it off the active tab). A disabled item is dimmed and has no pointer cursor.

## How it behaves

- Full pages on (the default): a click runs `layout.select` on the `pages` stack with the child `page-<item id>` (`page-agents`, `page-work`, `page-runs`, `page-sources`, `page-projects`, `page-wakeups`, `page-artifacts`, `page-squads`) and never a tab or pane command. The item of the shown page, clicked again, and `Agents` select `page-agents`, the way back to the terminals; `Agents` and `Artifacts` are page items and exist only in this mode. `Settings` still opens the Config dialog.
- Full pages off: a click runs the commands `_lib/nav.js` builds for the item: a screen opens as a tab (a tab that already shows it is selected); `Work` is the Board alone (Tasks stays in the right sidebar), `Runs` is the Runs screen alone, `Squads` is the Agents screen alone, `Sources` is Jira | GitHub (a tab with that name that already shows BOTH screens is selected; a tab with only one of them is not reused, the full preset opens in a new tab); `Settings` opens the Config dialog.
- Full pages on: the active item is read on each render from the stack's shown child (`stack.active`, e.g. `page-agents` highlights `Agents`), never from the active tab.
- Full pages off: the active item is read on each render from the active tab of the active space: the item of the focused pane of that tab (a tab can mix screens), or, with no focused pane there, the first item with one of its screens. An unknown tab leaves none active. Nothing is stored here.
- An item is disabled when a screen it needs is off in Drover Config, or while that screen's settings still load. `Sources` needs both of its screens; `Work`, `Runs` and `Squads` need their one screen (`drover-board`, `drover-runs`, `drover-agents`).
- The clock repaints every 30 s. A focus change or a clock tick never runs a command, starts an agent or answers an ask. There is no Needs cache and no 1 s timer here.
- Enabled items are keyboard tab stops in visual order; Enter or Space runs the same path as a click. A disabled item is not focusable.
- Todos and Reader are not items: they open from Cmd+K.

## Built from

- Mod `drover-nav`, `place: none`, `main.js`, the shared `_lib` copies listed in `_lib/copies.txt` (`nav.js` holds the items and the actions).
- `herdr` imports: `spaces`, `panes`, `run`, `openOverlay`, `theme`, `shared`.
- Herdr commands: `layout.select`, `layout.hide`, `layout.show` (Full pages on); `tab.new`, `tab.select`, `pane.focus`, `pane.split` (Full pages off).

## Watch out

- Preview coming: no preview.png yet (needs a native window).
- Render reads memory only: no exec, file read or write, timer or spawn.
- The layout block id must be `nav`, first child of `root`, `size.px` 76, `window_drag: true`, in `_layouts/drover.json`.
- Icons are Lucide svg files drawn with `svg(path)` at 22px (`icons/LICENSE` has the ISC and Feather MIT notices). Herdr has no hover label API used here: the label is always shown.
- The main rail owns the Dock badge independently of the current tab style; the Artifacts placeholder does not write it.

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

- Each item opens its screen (its page, with Full pages on); the active item is highlighted (the shown page, or with Full pages off the active tab; with Full pages off an unknown tab highlights none).
- A screen that is off gives a dimmed item that does nothing.
- The traffic lights do not overlap an item.
- `herdr-app check` on the mod passes.
