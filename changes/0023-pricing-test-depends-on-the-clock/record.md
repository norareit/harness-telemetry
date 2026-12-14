---
kind: bug
status: approved
timestamp: 2026-12-14T12:45:08Z
supersedes:
---

# A pricing test that depends on the clock

## Log

- 2026-12-14T12:45:08Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec, at the request of the
  human, for the test that a run of unit 0022 saw fail. Reproduced it, 13 of 60 runs, and tried the fix in a copy, 0
  of 60. The status is `draft`
- 2026-12-14T12:45:18Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, found that the unit needs no plan: the
  fix is one step in one test
- 2026-12-14T12:48:16Z [human] approved the spec. The status is `approved`
- 2026-12-14T12:48:41Z [Claude Code, anthropic/claude-opus-5-5] as the planner, read the spec against the tree on the
  unit's branch and found that the fix needs no plan: it is one change in one test of `pricing.test.js`, which is also
  the regression test, followed by the check with the preloaded module that the spec asks to log. The test and the
  stamping of `priced_at` are as the spec describes them
- 2026-12-14T12:48:54Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`

## Amendments
