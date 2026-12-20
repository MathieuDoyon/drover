# Project Drover

A **project Drover** is a Drover bound to one project. It works that project's Ready cards from the project's repo. Each project has at most one.

## Open or go to it

Open **Projects** in the left nav. Each row has a status dot and one button:

| Dot | Button | Meaning |
| --- | --- | --- |
| none | **Open Drover** | No live Drover for this project. Click to start one. |
| idle or live | **Go to Drover** | A Drover is running. Click to focus that exact terminal. A second one is never started. |
| none | **Opening…** | A start is in flight (also when another window started it). The button is off until it ends. |

**Open Drover** starts the Drover in a new space named after the project, at the project's default repo. Your other spaces are not touched. The dot turns on only when the terminal exists: a failed start shows an error notice and leaves the dot off.

The dot is **live** while the Drover is working or blocked, and **idle** while it waits. A run that ended, or whose terminal is gone, counts as no Drover.

## When the button is off

- **A project on another machine** can not start a local Drover. Open its Drover on that machine.
- **A project with no repo path**: press Edit and add a repo. The Drover opens in a git repo, not in whatever folder you were in.
- **A project you removed** is gone from the list.

Renaming a project keeps its Drover: it is found by the project id.

## Other places

- **Squads** has a **Project** selector. It picks the project a Drover (or any agent or squad) started with ▶ opens in.
- The **Tasks** and **Board** screens say "No project Drover. Open one in Projects." when no project has a live Drover and there are no cards. The link opens Projects.
