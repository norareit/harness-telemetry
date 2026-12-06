---
kind: task
status: approved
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

## Amendments
