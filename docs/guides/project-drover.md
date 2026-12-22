# Project Drover

A **project Drover** is the Main coordinator agent bound to one project: the agent marked `coordinator: true`, or the compatibility fallback whose `id === "drover"`. It works that project's Ready cards from the project's repo. Each project has at most one. The buttons below use the coordinator's name: **Open Drover** reads **Open Boss** when Boss is the Main coordinator.

## Open or go to it

Open **Projects** in the left nav. Each row has a status dot and one button:

| Dot | Button | Meaning |
| --- | --- | --- |
| none | **Open <Name>** | No live coordinator for this project. Click to start one. |
| idle or live | **Go to <Name>** | A coordinator is running. Click to focus that exact terminal. A second one is never started. |
| none | **Opening…** | A start is in flight (also when another window started it). The button is off until it ends. |

**Open <Name>** starts the Main coordinator in a new space named after the project, at the project's default repo. Your other spaces are not touched. The dot turns on only when the terminal exists: a failed start shows an error notice and leaves the dot off.

Worktree runs of the project use that same project workspace: they open as tabs in it instead of making one Herdr space per task. If no project space exists yet, the first worktree run creates one named after the project and later runs join it.

The dot is **live** while the Drover is working or blocked, and **idle** while it waits. A run that ended, or whose terminal is gone, counts as no Drover.

## When the button is off

- **No Main coordinator is configured**: open **Squads**, edit an agent and mark it **Main coordinator**. Until then **Open <Name>** is off.
- **A project on another machine** can not start a local Drover. Open its Drover on that machine.
- **A project with no repo path**: press Edit and add a repo. The Drover opens in a git repo, not in whatever folder you were in.
- **A project you removed** is gone from the list.

Renaming a project keeps its Drover: it is found by the project id.

## Other places

- **Squads** has a **Project** selector. It picks the project a Drover (or any agent or squad) started with ▶ opens in.
- The **Tasks** and **Board** screens say "No project Drover. Open one in Projects." when no project has a live Drover and there are no cards. The link opens Projects.
