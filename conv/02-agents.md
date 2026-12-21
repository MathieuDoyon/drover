# Agents

- Read the relevant files and preserve unrelated work. Distinguish verified behavior, user requirements, proposals, and historical evidence.
- Drover ships zero built-in agents, squads, or souls. Do not add hidden seeds or automatic imports. Users can build and host their own squad factory in a github.com or gitlab.com repository, public or private, and point Drover at its Factory URL; every catalog import stays dry-run-first and explicit.
- The Main coordinator is explicit `coordinator: true` first, then the compatibility fallback `id === "drover"`, then none. Do not hard-code the Drover name in UI or orchestration logic: labels and report targets use the resolved coordinator's display name.
- Live connector or auth setup, service installation, changes to the user's Herdr app or core, and outward actions (push, PR, comments) need their own approved scope.
- Use `hc` for grooming-agent orchestration. Discover installed command syntax and available models before launching.
- Assign non-overlapping output ownership. Review combined results and reconcile contradictions before presenting an approved plan.
- Stop on permission or authentication dialogs and report the blocker. Never bypass them with forced input.
- Report evidence, missing checks, and remaining decisions. A model listing or successful process launch does not prove a completed task.
- Chain grant: a card that passes the low-risk checklist in [the Drover soul](../factory/agents/drover.md) may be given with "GO + whole chain": the Drover then runs the written chain (PR, checks, pinned merge on green; then once per run after the last merge: install (`bash mods/install.sh`, which runs no tests; `git diff --quiet` proving the merged tree equals the PR head skips the main CI wait), public-sync dry run then push, public CI; then card done with issue sync, squad close) without another owner word. Each step stops on its own failure and revokes the grant; the leak check, the pre-PR gate and the native UI check are unchanged.
