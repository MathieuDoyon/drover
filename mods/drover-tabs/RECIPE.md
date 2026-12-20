# Drover Tabs

The tab bar of the `drover` layout: capsule tabs with agent status and the Tasks toggle. The screens and presets are in `drover-nav`.

![Drover Tabs](preview.png)

## What you see

A 42px bar. Left: round capsule tabs (the first shows a terminal glyph and a number) and a `+` capsule. Right: `Tasks`. The active tab is highlighted; a tab with an agent shows a spinner (working), a needs-you mark (blocked) or a done mark.

## How it behaves

- `Tasks` (or `cmd-alt-b` under `layout:drover`) toggles the layout's `drover` column; a right click on a tab opens the Herdr tab menu; `+` opens the shipped `new-menu`.
- T3-style tabs (Settings > Interface, `drover-nav.t3_tabs`, off by default) live-switches the Agents page to `drover-t3-tabs`, which also carries the TR1 right-end controls (actions sheet popup `drover-tabs` `part: "actions"`, Drover sidebar clipboard icon, right column panel-right icon, exclusive dock via `_lib/dock.js`, and `drover-t3-tabs.dock-drover` / `drover-t3-tabs.dock-column` commands).
- Right column parts (`drover-tabs` `props.part`): `panel-tabs` (Files | Changes selector) and `actions` (space machine, Open in Finder, per-space saved shell actions persisted in `drover.space_actions` with `+ Add action`, and `Review` to open the Changes panel).

## Built from

- Mod `drover-tabs`, `place: none`, `main.js` (about 160 lines). Based on the shipped tabs mod.
- `herdr` imports: `spaces`, `panes`, `run`, `openOverlay`, `theme`, `window`, `layout`, `settings`, `shared`.
- Herdr commands: `tab.select`, `tab.move`, `tab.rename`, `tab.close`, `layout.toggle`.
- The left padding clears the traffic lights past the 64px `nav` block and the sidebar.

## Watch out

- Shared state keys are named in `_lib/store.js` (`drover.tasks`, `drover.projects`), `_lib/wake.js` (`drover.wakeups`) and `_lib/runs.js` (`drover.agents`, `drover.runs`). `mods/install.sh` copies the `_lib` files listed in `_lib/copies.txt` next to `main.js`; a copy of the mod alone must carry them.
- Only useful in the `drover` layout (it expects a `drover` column to toggle).
- It opens the shipped `menu` and `new-menu` mods: they ship with Herdr and must exist in the Herdr home.
- The Dock badge is owned by the nav rail; its setting stays `drover-tabs.dock_badge`.
- Colors, borders and radii come from `theme()`; no hex value is hard coded. The `Tasks` capsule follows the `enabled` switch of `drover-tasks`.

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

- `Tasks` hides and shows the right column.
- A blocked agent shows on the tab's mark.
- The bar has no `Drover ▾` menu, no `Agents N` capsule and no needs chip.
- `herdr-app check` on the mod passes.
