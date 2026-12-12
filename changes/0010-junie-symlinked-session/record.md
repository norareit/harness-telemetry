---
kind: bug
status: in-progress
timestamp: 2026-12-07T23:21:43Z
---

# A Junie session reached through a symlink keeps its keys

## Log

- 2026-12-07T23:21:44Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec of the bug the
  implementer of unit 0002 noted in the Junie source of unit 0001, at the human's request, after reproducing it on
  master in a temporary directory. The reproduction showed it counts the first responses twice, under a new session id,
  beyond the second resume point the note named. The status is `draft`
- 2026-12-12T20:54:18Z [human] approved the spec. The status is `approved`
- 2026-12-12T21:01:32Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against the tree at
  `3c96189`, after trying the fix and drafts of its tests there and reverting them
- 2026-12-12T21:02:02Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`

## Amendments
