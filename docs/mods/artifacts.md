# Artifacts

`drover-artifacts`. The Markdown files that agents write to the work folder (`~/.config/drover-herdr/work/<project id>/`), as a folded tree grouped by project, with a read-only reader beside it.

## Open it

Left nav → `Artifacts` (Full pages on). It is a child of the `pages` stack in `layouts/drover.json`; it has no tab of its own.

## What the page shows

- Header: `Artifacts`, the count (`2,046 Markdown files · 3 projects + 2 other`), Refresh and the Drover sidebar button.
- Left, 400 px: a filter box (`/` focuses it) matching the file name, folder or card id, the chips `All projects` (click for the next project) and `Newest first` (click for `Name A–Z`), and the tree.
- The tree is project, then folder. A project is its name from Projects; `_free` shows as `No project`, and an id that Projects does not know as `Unknown project` with the id. Files directly in a project folder are `Lane logs` (`lane-*.md`) or `Loose files`. Empty folders are hidden. Groups start folded except the newest project and its two newest folders. A folder shows its 3 newest files and `Show N more`.
- With a filter every project opens flat with its matching files (5, then `Show N more`), the match is highlighted, groups with no match vanish, and a selected file that no longer matches stays pinned on top (`selected · folder/`) while the reader says `Hidden by the filter`.
- Right: the file's path, time and size, a `Read-only` badge, `Copy path`, `Open in Finder`, and the Markdown. Raw HTML in a file is never drawn: a tag shows as text. Links do nothing.

## How it works

- One scan on open and on Refresh, by the read-only helper `mods/drover-agents/bin/drover-artifacts`: it never follows a symlink, skips folders that start with `.`, lists at most 20,000 files and reads at most 256 KB of a file. Nothing is written.
- The tree is built in `mods/_lib/artifactspage.js` and renders the rows of open groups only, so about 2,000 files open without a render timeout.

## Rebuild it

[`RECIPE.md`](../../mods/drover-artifacts/RECIPE.md) is the brief another agent can build this mod from. Back to the [mods index](../README.md#the-mods).
