---
kind: bug
status: in-progress
timestamp: 2026-12-12T13:57:47Z
---

# 0020 The extra homes check counts the remainders of OpenCode 2

## Log

- 2026-12-12T13:57:48Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec of the undercount in
  `doctor`'s "extra homes" check that the spec review of unit 0019 brought up, at the human's request, after reproducing
  it with synthetic homes in a temporary directory. The status is `draft`
- 2026-12-12T14:00:16Z [human] approved the spec. The status is `approved`
- 2026-12-12T18:24:54Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan. The count the spec asks
  for is in the tree since unit 0019, as `countHomeDatabaseEvents`, so the fix is the check calling it
- 2026-12-12T18:25:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`

## Amendments
