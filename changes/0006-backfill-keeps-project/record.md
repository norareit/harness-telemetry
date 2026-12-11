---
kind: bug
status: in-progress
timestamp: 2026-12-05T13:56:26Z
---

# A re-read keeps the stored project

## Log

- 2026-12-05T13:56:26Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec from a backfill of a
  scratch copy of the desktop client's live data directory, with master's code. The status is `draft`
- 2026-12-11T00:24:17Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, took BTR1 into the spec on the human's
  request, as R7: `backfill --dry-run` reports what a backfill would change, field by field, and writes nothing. Added
  the usage decision, two decisions on the dry run, a non-goal and BTR2. The status stays `draft`
- 2026-12-11T00:25:53Z [human] approved the spec. The status is `approved`
- 2026-12-11T10:42:53Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan: the stored project is
  taken in one pure step of the extraction loop shared by every harness, after two refactors that share the extraction
  pass, and `backfill --dry-run` runs the same pass in a transaction that is always rolled back. R4 is a check the human
  makes on the desktop client
- 2026-12-11T10:44:04Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`

## Amendments
