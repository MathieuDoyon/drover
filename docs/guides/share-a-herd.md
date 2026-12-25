# Share a herd, or move it to a new machine

Your agents and squads (the herd) can move in two explicit ways: a factory URL (the first-run and Squads factory flow, with a dry run and soul texts) or one JSON file (below). Nothing is imported silently in either flow. The reference is in [Agents and the herd](../agents.md#share-a-herd-and-move-it-to-a-new-machine); this guide is the short walk-through.

## Build and host a squad factory

1. Create or import the agents and squads you want in **Squads**. Mark at most one agent as **Main coordinator** if the factory needs one.
2. Run `drover agents export --factory <dir>`. The export writes `factory.md`, `agents/<id>.md` and `squads/<id>.md`, plus `agents/_herd.md` when shared soul rules exist; it refuses detected secrets, another person's home path, and a target folder it cannot replace safely. Factories carry soul texts, not per-agent Extra instructions. The export contains the whole saved herd, including soul texts, and its secret scan is best effort: read every generated file before publishing.
3. Edit `factory.md` so its name and description describe your herd, then commit and push the reviewed folder to a github.com or gitlab.com repository, public or private. It can be the repository root or a subfolder.
4. Copy the repository link or tree link. In Drover, paste it in the first-run prompt or in left nav → `Drover` → **Squads & factory** → **Factory URL**, then press **Check**.
5. Open **Squads** → **Review import**, read the dry run (one row per agent; a change to something you already have is never ticked for you), and import explicitly.

A private repository uses your existing Git credential helper; never put a token in the URL. The exact layout and coordinator semantics are in [Agents and the herd](../agents.md#build-and-host-your-own-squad-factory).

## Factory import on a fresh machine

1. Open **Squads**. On a profile that has never saved a herd and has no factory URL, the first-run panel is prefilled with the public starter factory suggestion. Paste your own factory URL instead if you have one.
2. Click **Check and review**. The check saves the address only after it finds a factory, then opens the dry run. Offline or an invalid link writes nothing and opens nothing.
3. Read the plan, including every command and untrusted soul text, then click **Import** only if you want those local copies. Cancel writes nothing. Refreshing the factory later never changes the copies you imported.

**Not now** writes nothing and hides the panel for that Squads view. It is not a permanent dismissal (that would itself be a write), so a still-fresh profile asks again when the screen is reopened. A saved herd, even one you deliberately emptied, is never restored or replaced.

## JSON export

1. Squads → **Export…**. Everything is ticked; untick what you do not want to share. A ticked squad keeps its leader and members ticked.
2. Read the scan line and the text. A secret-shaped hit blocks the export and names the agent, field and rule (never the value). Edit the agent, then export again.
3. **Copy JSON**, or **Save to exports folder** (`~/.config/drover-herdr/exports/drover-herdr-agents-<date>.json`).

Headless or in a script: `drover agents export --out herd.json` (add `--agent <id>` or `--squad <id>` to pick). With no saved herd, a malformed herd or a deliberately empty herd this fails; there is no built-in substitute.

## Import

1. On the new machine, Squads → **Import…**. Paste the JSON, or give a path to the file on that machine.
2. Read the preview. Each row says `add`, `skip`, `copy` or `overwrite`, with the full `command` and `instructions`. Nothing is written until you press **Apply**. **Read the commands**: an imported agent runs that command on your machine.
3. Apply, then re-add environment variables (see below) and check the souls.

Headless: `drover agents import herd.json` prints the plan and a token and writes nothing. `drover agents import herd.json --confirm <token>` applies it. The CLI only adds new ids and skips identical ones; a clash keeps yours. For copy or overwrite, use the Squads screen.

## After moving to a new machine

- Install the harnesses the commands use (`claude`, `codex`) and sign in.
- Re-add each agent's environment variables in its editor. Nothing secret travelled.
- Check that your souls match the sender's (a warning tells you when they differ). Use a factory when the soul texts themselves should travel; JSON carries only their names and hashes.
- Projects, tasks and wakeups are not part of the file. Re-create projects with `drover project add`; cards come back from GitHub or Jira.

## Headless machine over `hc`

> **Legacy, local-app-only.** This recipe needs an existing Drover app or mod consumer on the remote machine. It is **not supported** on a machine set up as in [Remote machines](remote-machines.md) (no app, no mods): there `agents export` fails and `agents import` only queues. Moving a herd to such a machine is pending.

A machine with no screen has no Squads dialog. Use the CLI there, and carry the file with `hc`. Set the machine up first: [Remote machines](remote-machines.md). Paths are relative to that machine's home, as `hc file` takes them. The examples use `<machine>`, a name from `hc machine ls`.

Drover on that machine needs mods with **protocol 4** for `agents import`, and `agents export` falls back to an open mod when it has no `node`. To check a machine, run the dry run on it with a real file (`drover agents import herd-in.json`): an old Drover mod answers "too old … protocol 4 needed" and changes nothing. An old `drover` script without the verb only prints usage.

Read the herd of the remote machine (read-only):

```sh
hc exec --on <machine> sh -c 'bash -lc "drover agents export --out herd.json"'
hc file read --on <machine> herd.json > herd-remote.json
```

Put a file on the remote machine and dry-run the import there:

```sh
hc file write --on <machine> herd-in.json < herd.json
hc exec --on <machine> sh -c 'bash -lc "drover agents import herd-in.json"'          # dry run: plan + token, writes nothing
hc exec --on <machine> sh -c 'bash -lc "drover agents import herd-in.json --confirm <token>"'
```

A remote write is yours to do explicitly; Drover never pushes a herd to another machine by itself.

`queued` is not restored. With no Tasks, Needs you, Board or Wakeups mod open, `drover agents import … --confirm` answers `queued:` and waits in `data/drover-inbox`. It applies when a mod opens, and it is void after 1 hour. A confirm is `stale` (nothing written) when the file changed since the dry run or the machine's herd changed before it applies. Once queued, the request carries a copy of the file: editing or deleting `herd-in.json` afterwards does not change it. Read the answer, then run `drover squads` to see the herd.
