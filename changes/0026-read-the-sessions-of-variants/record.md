---
kind: feature
status: implemented
timestamp: 2026-12-16T12:16:46Z
supersedes:
---

# 0026 Read the sessions of AgentRite's variants

## Log

- 2026-12-16T12:16:46Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec at the request of the
  human, who wants this project to keep reading the sessions of AgentRite's variants once AgentRite's unit 0181 gives
  each variant a directory of its own, the spec to be checked against that unit once it is implemented. The status is
  `draft`
- 2026-12-16T17:39:09Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `fc09d1c`. Findings F1 and F2 are in
  `.reviews/0026-read-the-sessions-of-variants/spec-review-2026-12-16T173844Z-gpt-6.3-astra.md`. Checked the layout
  against AgentRite unit 0181 at `f8e76806`. I could not check the release’s `SANDBOX.md`, as the latest npm release,
  9.5.1, predates that unit.
- 2026-12-16T18:11:45Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, revised the spec for F2 of the spec
  review, which the human decided to record as a limitation: R1 no longer states what `project` `*` stands for when
  `home` holds no `*`, R3 no longer tests it, and a decision records such an entry as outside the supported usage. F1
  awaits the human's decision. The status stays `draft`
- 2026-12-16T18:13:28Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, revised the spec for F1 of the spec
  review, which the human decided to fix: R2 has the README say that on each device the installation is updated to a
  version holding this unit before the entry for variants is added to `config.json`, and why. The human noted that this
  holds for every device that runs AgentRite's sandbox, which the non-goal on a device's configuration now says. Every
  finding of the spec review is decided. The status stays `draft`
- 2026-12-16T18:17:04Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `94f6321` as a delta from `fc09d1c`. No findings. The review is in
  `.reviews/0026-read-the-sessions-of-variants/spec-review-2026-12-16T181650Z-gpt-6.3-astra.md`. I could not check the
  published `SANDBOX.md` for AgentRite unit 0181 because the latest npm release, 9.5.1, predates it.
- 2026-12-16T18:17:33Z [human] approved the spec. The status is `approved`
- 2026-12-16T18:19:41Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan against the tree at
  `0dff7b2`. Project `*` is resolved where every home's project is set, in `agent/src/homes.js`, with unit tests and an
  in-process sync of two projects with a variant each, and the README's "Extra homes" gives the entry for variants. The
  layout was checked against AgentRite unit 0181 at `f8e76806` by the spec review; the published release's `SANDBOX.md`
  could not be checked, as the latest release, 9.5.1, predates that unit. The status stays `approved`
- 2026-12-16T18:20:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work at `190a5f2`. The
  status is `in-progress`
- 2026-12-16T18:21:25Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the plan. At `2dd96c3`, the
  tests' commit, `npm test` in `agent/` ran 772 tests: 769 passed and 3 failed, the two new `expandHomes` tests of
  `project` `*` and the sync of two variants, each with `*` as the project. The test of a project that is not `*`
  passed. At `8a9f4f0`, `npm test` passed all 772, also with `HOME` an empty temporary directory. The diff from
  `190a5f2` touches only the files the plan names and the unit's directory, and the live installation was not touched
- 2026-12-16T18:21:25Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted two things outside the plan
  and left both as they are. The `//homes` comment of `agent/config.example.json` lists example entries without the one
  for variants, which R2 asks of the README only. The layout is still not checked against a released `SANDBOX.md`, as
  the latest AgentRite release is still 9.5.1
- 2026-12-16T18:23:13Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `afa6991` for merging in a
  full review. Returned `P1`, `C1` and `C2`. The findings are in
  `.reviews/0026-read-the-sessions-of-variants/review-2026-12-16T182246Z-openai-gpt-6.3-astra.md`. I could not verify
  the upstream layout check or compare with a published release containing AgentRite 0181. I did not inspect the live
  installation.
- 2026-12-16T18:23:21Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `afa6991` for merging as a
  full review. Returned `C1` and `C2`. The findings are in
  `.reviews/0026-read-the-sessions-of-variants/review-2026-12-16T182300Z-openai-gpt-6.2-sol.md`. Could not verify the
  layout against a published `SANDBOX.md` that includes AgentRite unit 0181.
- 2026-12-16T18:26:03Z [Claude Code, anthropic/claude-fable-5-2] as the reviewer, reviewed the unit at `afa6991` for
  merging as a full review. Returned `C1` and `C2`. The findings are in
  `.reviews/0026-read-the-sessions-of-variants/review-2026-12-16T182528Z-claude-fable-5-2.md`. Did not verify the layout
  against the release of AgentRite that holds its unit 0181, as none is published, nor that the live installation was
  left untouched, which this sandbox cannot see
- 2026-12-16T18:26:41Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `afa6991` into one. Returned `P1`, `C1` and `C2`. Blocking findings: `C1`, `C2`. The merged review is
  `.reviews/0026-read-the-sessions-of-variants/merged-2026-12-16T182641Z-anthropic-claude-sonnet-5-5.md`, of the source
  reviews `review-2026-12-16T182246Z-openai-gpt-6.3-astra.md`, `review-2026-12-16T182300Z-openai-gpt-6.2-sol.md` and
  `review-2026-12-16T182528Z-claude-fable-5-2.md`. No source review was left out
- 2026-12-16T18:27:14Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `P1`, `C1` and `C2` of
  the merged review of `afa6991`, as accepted by the definition of the orchestrator, and fixed them. `P1`: the test run
  task of `plan.md` names R1 and R3. In `ec91a9b`, `C1`: `m`, `a` and `b` are now `match`, `left` and `right`; `C2`:
  `projectOf` takes the entry's `project` in place of the entry. On `ec91a9b`, `npm test` in `agent/` passed all 772
  tests, also with `HOME` an empty temporary directory
- 2026-12-16T18:28:00Z [Claude Code, anthropic/claude-fable-5-2] as the reviewer, reviewed the unit at `279bc63` for
  merging as a delta review from `afa6991`. Returned no findings, and reported none of the last review again. The review
  is in `.reviews/0026-read-the-sessions-of-variants/review-2026-12-16T182742Z-claude-fable-5-2.md`. Did not verify the
  layout against the release of AgentRite that holds its unit 0181, as none is published, nor that the live installation
  was left untouched, which this sandbox cannot see
- 2026-12-16T18:28:04Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `279bc63` for merging as a
  delta review from `afa6991`. Returned no findings. The review is in
  `.reviews/0026-read-the-sessions-of-variants/review-2026-12-16T182748Z-openai-gpt-6.2-sol.md`. Could not verify the
  layout against a published `SANDBOX.md` that includes AgentRite unit 0181.
- 2026-12-16T18:28:12Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `279bc63` for merging as a
  delta review from `afa6991`. No findings. The review is in
  `.reviews/0026-read-the-sessions-of-variants/review-2026-12-16T182757Z-openai-gpt-6.3-astra.md`.
- 2026-12-16T18:28:31Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `279bc63` into one. Returned no findings, and `P1`, `C1` and `C2` are corrected. Blocking findings: none. The
  merged review is
  `.reviews/0026-read-the-sessions-of-variants/merged-2026-12-16T182831Z-anthropic-claude-sonnet-5-5.md`, of the source
  reviews `review-2026-12-16T182742Z-claude-fable-5-2.md`, `review-2026-12-16T182748Z-openai-gpt-6.2-sol.md` and
  `review-2026-12-16T182757Z-openai-gpt-6.3-astra.md`. No source review was left out
- 2026-12-16T18:50:31Z [human] set the unit to implemented, on the review at `279bc63`. The status is `implemented`

## Amendments
