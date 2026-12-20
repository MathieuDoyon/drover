# Artifacts

The Markdown files agents wrote to the work folder, by project, with a read-only reader.

## What you see

A page with a header (title, `2,046 Markdown files · 3 projects + 2 other`, Refresh, the Drover sidebar button), a 400 px list and a reader. The list has a filter box (`/` focuses it), the chips `All projects` and `Newest first`, and a tree: project, then folder, then file, with `Lane logs`, `Loose files` and `Show N more`. The reader has the path, time and size, a `Read-only` badge, `Copy path`, `Open in Finder` and the rendered Markdown.

## How it behaves

- Groups start folded (the newest project and its two newest folders open); a folder shows its 3 newest files. The filter opens every group flat, highlights the match, hides groups with none and pins a selected file it hides (`Hidden by the filter`).
- `_free` is `No project`; an id Projects does not know is `Unknown project` with the id. Empty folders do not show.
- Raw HTML in a file is shown as text, never drawn. Links do nothing. Nothing is written.

## Built from

- Mod `drover-artifacts`, `place: none`, `main.js`. The page fills `page-artifacts` of `layouts/drover.json`.
- The model is `_lib/artifactspage.js` (index, tree, filter, Show more, path safety). The scan and the bounded reads are done by `drover-agents/bin/drover-artifacts` (read-only, no symlink followed).
- Reader: the kit's `TextView.markdown(id, text).raw_html(false).selectable()`.

## Watch out

- Preview coming: no preview.png yet.
- `mods/install.sh` copies the `_lib` files listed in `_lib/copies.txt` next to `main.js`; a copy of the mod alone must carry them, and needs `drover-agents` for the helper.
- Colors come from `theme()`; the match highlight uses the `selection` color (no hard-coded hex).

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

- Opening the page with about 2,000 files shows the folded tree at once.
- Selecting a file shows it; a `<img onerror=…>` in it shows as text.
- `herdr-app check` on the mod passes.
