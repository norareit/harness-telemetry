---
kind: task
status: implemented
timestamp: 2026-12-07T01:03:26Z
---

# 0008 Move to AgentRite 9.0.0

## Log

- 2026-12-07T01:03:26Z [human] asked for every AgentRite project to move to 9.0.0, the release that supports OpenCode 2
  only, as the host moves to OpenCode 2
- 2026-12-07T01:03:26Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote this record. A task: the release
  is named and its "Worth knowing when you update" sections say what a project does. The project is on 8.5.0, so the
  move also takes in the sections of 9.0.0. The work is:
    - `npm install --save-dev agentrite@9.0.0`, which moves the devDependency from 8.5.0 to 9.0.0 (with a caret, as now)
      and changes `package-lock.json`
    - `npx agentrite refresh`, committing what it rewrites with the move. In 9.0.0 it also writes the `pre-commit` hook
      in `.git/hooks/`, which is not tracked
    - `npm run check-changes`, after the move
    - A start of the sandbox, which the human runs: the first start after the update builds the image again, now on
      Debian 13. OpenCode 2 in this project's sandbox is logged in to once, at that first start, since each project's
      sandbox keeps its own login
  What the release changes for this project, as read from `agentrite.json`, `sandbox/` and `changes/` before writing:
    - `agentrite.json` names `opencode`, so 9.0.0 needs OpenCode 2 on the host. The host runs OpenCode 2.4.5 since its
      change 0013. `sandbox/compose.project.yml` gives no `OPENCODE_VERSION`, so no version of 1 is refused
    - The host's local model providers stay in OpenCode 1's shape, which 9.0.0 still reads
    - `sandbox/Dockerfile` installs `rsync` with apt, a package Debian 13 has. It sets no `ENV PATH`
    - Every role `agentrite.json` names is the kit's own, so no role of the project's own has a name 9.0.0 reserves or a
      `parallelizable` it refuses
    - No unit is `in-progress`, so no review or proposed decline in the old words waits for `npx agentrite complete`
    - From the refresh on, a commit that stages a Markdown file with a line of prose over 120 characters is refused
      until `npx agentrite wrap` has wrapped it
    - `./sandbox.sh <unit>` refuses a unit that is `draft` on the default branch, so this unit is approved before it is
      run in the sandbox
  Not checked: what the refresh of 9.0.0 rewrites here, the image build on Debian 13, and the OpenCode 2 login in the
  sandbox. Status left at `draft` for the human's approval
- 2026-12-07T12:09:29Z [human] asked for the local model server to be available in every project, `"modelServer": true`,
  and for every project to support every harness of the kit, adding Codex, `codex`, Junie, `junie`, and Antigravity CLI,
  `agy`, to `harnesses`, as part of this move
- 2026-12-07T12:09:29Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, widened the work to the request.
  agentrite-gui took in Junie and Antigravity CLI the same way in its unit 0001. The work gains:
    - `"modelServer": false` in `agentrite.json` becomes `true`
    - `harnesses` in `agentrite.json` becomes `["claude", "opencode", "codex", "junie", "agy"]`, the five harnesses
      9.0.0 knows, and `npx agentrite init` of 9.0.0 writes the `.codex/config.toml`, `.junie/AGENTS.md` and
      `.agents/AGENTS.md` that go with them. The refresh writes the role wrappers in `.codex/agents/`, `.junie/agents/`
      and `.agents/agents/`. None of `.codex/`, `.junie/` and `.agents/` exists here yet
    - `.codex/agents/`, `.junie/agents/` and `.agents/agents/` added to the list of wrapper directories in `AGENTS.md`,
      after `.opencode/agents/` on line 23
  What this changes for the project, as read from `agentrite.json`, `AGENTS.md`, the kit's `SETUP.md` and `SANDBOX.md`
  of 9.0.0 and the host before writing:
    - Each start admits the local model server at `host.docker.internal:11434`, and gives OpenCode in the sandbox the
      host's local providers: `llamacpp`, from `~/.config/opencode/opencode.jsonc`, in OpenCode 1's shape. The server
      listens on `0.0.0.0:11434`. The container reaches the server's whole API, as any program on the host does
    - Codex is logged in once per log directory, with `codex login --device-auth` in the sandbox for a ChatGPT account,
      which the human runs. On the host, Codex reads `.codex/config.toml` and `.codex/agents/` only once the developer
      has marked the project trusted in Codex; in the sandbox it is trusted for every run. The host has Codex 0.167.0
    - Junie is given the token of `~/.config/agentrite/junie-token`, which exists with mode 600, at each start, so there
      is no login in the sandbox. A run of Junie rings no bell
    - Antigravity CLI is logged in once per log directory, with `./sandbox.sh --in-place agy`, which the human runs. Its
      telemetry is turned off in the account, with `/config` in an interactive `agy`
    - The image holds the harnesses `harnesses` names, so the first start after the move also installs Codex, Junie and
      Antigravity CLI
    - Every role `agentrite.json` names is the kit's own, so none has a name 9.0.0 reserves for an agent of Codex, Junie
      or Antigravity CLI
  Not checked: whether the host's firewall lets the networks Compose makes reach port 11434, and a run of Codex, Junie
  or Antigravity CLI, on the host or in the sandbox. Status left at `draft` for the human's approval
- 2026-12-07T12:38:33Z [human] asked for the review-merger to be added to the project's roles as part of this move,
  since the update does not add it to an existing project by itself
- 2026-12-07T12:38:33Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, widened the work to the request. The
  work gains:
    - `roles` in `agentrite.json` gains `"review-merger": "node_modules/agentrite/roles/review-merger.md"` after the
      four, as "Updating a project to a newer kit" of the kit's `SETUP.md` gives it. `roles` holds only the kit's four
      now
    - The refresh, after that line, writes the review-merger's wrapper for each of the five harnesses, in
      `.claude/agents/`, `.opencode/agents/`, `.codex/agents/`, `.junie/agents/` and `.agents/agents/`, committed with
      the move
  The review-merger merges the reviews of several reviewers into one. No command requires it, and `AGENTS.md` holds no
  list of roles, so nothing else changes. Not checked: a run of the review-merger. Status left at `draft` for the
  human's approval
- 2026-12-07T13:45:51Z [human] approved the record. The status is `approved`
- 2026-12-07T13:46:22Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work, on the branch
  `task-0008-move-to-agentrite-9-0-0`. The status is `in-progress`
- 2026-12-07T13:46:56Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, made the move in `c005e40`:
  `agentrite` 8.5.0 to 9.0.0, `"modelServer": true`, the five harnesses, the review-merger in `roles`, and the three new
  wrapper directories in `AGENTS.md`. `npx agentrite init` with no argument wrote the new wrappers,
  `.codex/config.toml`, `.junie/AGENTS.md`, `.agents/AGENTS.md` and the `pre-commit` hook, and the
  `npx agentrite refresh` after it rewrote `.agentrite/instructions.md`. On `c005e40`, `npm run check-changes` exited 0,
  a second `refresh` reported every file up to date, and `npm test` in `agent/` passed 289 of 289. Not run: the start of
  the sandbox with its image build, the logins, and any run of a harness or of the review-merger. Concerns, none changed
  here: (1) `npx agentrite wrap --check` on the tracked Markdown would change `README.md` and
  `changes/history-003-store-effective-rates/plan.md`, so the new hook refuses a commit that stages either one until it
  is wrapped, although `AGENTS.md` grandfathers existing long lines and leaves the text of the history plans unchanged;
  (2) `AGENTS.md` still speaks of four roles, as the text `init` of 9.0.0 prints does, while the list now names five;
  (3) the setup commands for a fresh clone in `AGENTS.md` mention only the `commit-msg` hook, and `refresh` now writes
  `pre-commit` too
- 2026-12-07T13:56:57Z [Junie, google/gemini-4-neon] as the reviewer, reviewed the unit at `370b702` for merging as a
  full review. Returned no findings. The findings are in
  `.reviews/0008-move-to-agentrite-9-0-0/review-2026-12-07T135610Z-google-gemini-4-neon.md`. Did not verify the
  untracked pre-commit hook on the host, the second refresh run on the host, the Debian 13 sandbox image build, harness
  logins, or runs of the harnesses or review-merger
- 2026-12-07T14:00:18Z [Codex, openai/gpt-6] as the reviewer, reviewed the unit at `370b702` for merging as a full
  review. Returned `C1`. The findings are in `.reviews/0008-move-to-agentrite-9-0-0/review-2026-12-07T140018Z-gpt-6.md`.
  Did not verify host hook installation, sandbox startup, harness launches and logins, or model-server reachability.
- 2026-12-07T14:01:11Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `370b702` into one. Returned `C1`. Blocking findings: none. The merged review is
  `.reviews/0008-move-to-agentrite-9-0-0/merged-2026-12-07T140111Z-anthropic-claude-sonnet-5-5.md`, of the source
  reviews `review-2026-12-07T135610Z-google-gemini-4-neon.md` and `review-2026-12-07T140018Z-gpt-6.md`. No source review
  was left out
- 2026-12-07T14:03:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, applied `C1` of the merged review,
  and the correction of the role count, in `3211c78`: `AGENTS.md` now says that the `pre-commit` hook ends the
  grandfathering of long Markdown lines at the next commit of a file on the host, names both hooks in the setup of a
  fresh clone, and speaks of five roles. The human asked for those corrections, decided to leave `README.md` unwrapped
  for now, and reported the start of the sandbox, the logins and the Antigravity CLI step as done, none of which the
  implementer observed. On `3211c78`, `npm test` in `agent/` passed 289 of 289, `npm run check-changes` exited 0 and
  `npx agentrite refresh` reported every file up to date
- 2026-12-07T14:08:01Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `bee8972` as a delta review
  from `370b702`. Verified the correction of `C1` and returned no findings. Blocking findings: none. The findings are in
  `.reviews/0008-move-to-agentrite-9-0-0/review-2026-12-07T140717Z-openai-gpt-6.2-sol.md`. Did not independently verify
  sandbox startup, harness launches and logins, or model-server reachability.
- 2026-12-07T14:09:10Z [human] set the unit to implemented, on the review at `bee8972`. The status is `implemented`

## Amendments
