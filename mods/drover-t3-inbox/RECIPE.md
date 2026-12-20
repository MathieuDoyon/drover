# Drover T3 Inbox

## What you see

A T3-style agent sidebar on the left: header actions (Search, Add project, New agent, Filter), project scope tabs, and live agent rows with settle, snooze, pin, and row menus.

## How it behaves

- **Agent sidebar** (Drover Config → Interface, `drover-nav.agent_sidebar`, off by default) live-swaps the left sidebar between Herdr's native `spaces` / `agents` lists and `drover-t3-inbox`.
- Off by default: native `spaces` and `agents` remain untouched. Turning it off again restores only the native blocks it hid.
- Search opens `drover-jump`; Add project opens Drover Projects; New agent opens `new-menu`.
- Filter, snooze, row menu (`...` and right-click), and project tab popovers all open as floating overlays (`openOverlay` + `hang()`), never inline.

## Built from

The Apache-2.0 `herdr-t3` inbox mod (see `NOTICE`), in the hidden `agent-sidebar` block of `drover.json`. The namespace is `drover-t3-inbox`.

## Watch out

- Preview coming: no preview.png yet
- Local T3 state lives in `t3-state.js`; `store.js` is the shared Drover library copy managed by `mods/_lib/copies.txt`.
- Zoom uses Herdr commands without writing a layout file.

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

The sidebar toggles live via `drover-nav.agent_sidebar`, leaves native blocks untouched when off, opens all popovers as floating overlays, and `herdr-app check` passes.
