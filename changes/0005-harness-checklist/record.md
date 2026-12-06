---
kind: task
status: implemented
timestamp: 2026-12-05T13:38:32Z
---

# A checklist for harness sources

Several harnesses are about to be added (units 0001 to 0003, and more to come). What went wrong or had to be decided
for Claude Code and OpenCode is spread over the history plans and unit 0004, and a new source repeats a mistake
unless its spec is held against it.

The task adds `docs/harness-checklist.md`, a numbered list of what every unit that adds or changes a harness source
answers in its spec, each item naming the plans or units it was learned from. `AGENTS.md` gets a rule under
"Specific to this project" that a specifier writing such a unit, and a reviewer reviewing it, hold it against the
list. The README's layout table names the new file.

Holding the draft specs of units 0001 to 0003 against the list is not part of this task: each is a change to that
unit's own spec, made after this task is merged.

## Log

- 2026-12-05T13:38:32Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the record of the
  task. The status is `draft`
- 2026-12-06T17:28:47Z [human] approved the record. The status is `approved`
- 2026-12-06T17:38:25Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan. Most of the work is
  drawing the checklist's items from the history plans and unit 0004, so the plan maps each item to its sources for the
  implementer to check. The status stays `approved`
- 2026-12-06T18:10:00Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-06T18:11:00Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, checked the citations of the
  plan's items against the history plans and unit 0004 before writing them. Two were changed: history-017 was dropped
  from item 11, since it shows the worktree project and not where `agent` comes from, and history-001 took its
  place; item 5 cites history-001 for the reasoning counter (its section on OpenCode reasoning) and history-002 for
  bugs B and D. No item was dropped or added. Not checked: every sentence of every cited plan, only the passages that
  carry each lesson
- 2026-12-06T18:12:00Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, wrote `docs/harness-checklist.md`,
  the `AGENTS.md` subsection "Harness sources" and the README layout row, in `task-0005 Add the harness checklist`.
  The added lines are at most 120 characters and hold no em dash. `npm test` in `agent/` reported 289 of 289 passing
  on that tree, which no code change touched
- 2026-12-06T17:41:37Z [OpenCode, openai/gpt-6.1-sol] as the reviewer, reviewed unit 0005-harness-checklist at
  `aaff2d1744493ec08b5a491ad74eb773f589597a` in full. Returned C1 and C2, saved in
  `.reviews/0005-harness-checklist/review-round-1.md`. The change check, 289 tests and diff whitespace check passed.
  Historical sources were checked in relevant passages, not in full; the implementer's unlogged final check could
  not be verified. The status stays `in-progress`
- 2026-12-06T18:30:00Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted C2 of the first
  review by the definition of the orchestrator, and applied it: item 12 of `docs/harness-checklist.md` now also cites
  history-005, whose plan holds the regression for a partial trailing line, in `54ebb8a`
- 2026-12-06T18:31:00Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted C1 of the first
  review by the definition of the orchestrator, and applied it: on `54ebb8a`, `npm test` in `agent/` reported 289 of
  289 passing and `npm run check-changes` passed. The earlier entry is left as it was, since it recorded only the
  test run. The status stays `in-progress`
- 2026-12-06T17:42:51Z [OpenCode, openai/gpt-6.1-sol] as the reviewer, reviewed unit 0005-harness-checklist at
  `ce1fc9446e0e010416eba5b39a29650ba5cc5127` as a delta from `aaff2d1744493ec08b5a491ad74eb773f589597a`.
  Verified the corrections of C1 and C2 and returned no new findings. The change check, all 289 tests and the diff
  whitespace check passed. The review is saved in `.reviews/0005-harness-checklist/review-round-2.md`.
  The status stays `in-progress`
- 2026-12-06T18:01:45Z [human] accepted C1 and C2 of the first review as the implementer applied them
- 2026-12-06T18:01:45Z [Claude Code, anthropic/claude-opus-5-5] set the status to `implemented`: the human has
  decided every finding, and every task of the plan is ticked. The status is `implemented`

## Amendments
