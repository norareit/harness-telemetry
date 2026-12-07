---
kind: feature
status: in-progress
timestamp: 2026-12-04T12:32:05Z
---

# Read Codex usage

## Log

- 2026-12-04T12:32:05Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec from Codex 0.167.0's
  data on the desktop client and in the sandbox home `codex-check`. It holds open points to settle from sessions the
  maintainer runs before approval. The status is `draft`
- 2026-12-06T18:07:32Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, held the spec against
  `docs/harness-checklist.md` and added a section that names where each item is answered. Codex's service tier, rejected
  requests, compaction and retention are new open points. The status stays `draft`
- 2026-12-07T17:12:56Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, settled the open points from the
  sessions run on the desktop client and in the sandbox homes, and removed the section. A subagent's file is described
  by its first session line and its agent is its role, and a turn on the priority tier is recorded as the model with
  `-fast`, as OpenCode names it. Cache writes, rejected requests, compaction, retention and other tiers are known
  limits. The status stays `draft`
- 2026-12-07T17:18:21Z [human] approved the spec. The status is `approved`
- 2026-12-07T20:52:50Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan against the tree of the
  unit's branch. A resumed run takes the session and model fields of a rollout file from a context stored beside its
  cursor, and the identity of a file is shared with the Junie source in a refactoring commit. The two items of Beyond
  the request are not planned, as the human did not take them up
- 2026-12-07T20:54:10Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-07T20:55:59Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added to the plan a refactoring
  that moves the listing and the event filtering of a home's input into `homes.js`, since the Codex reader would
  otherwise repeat both
- 2026-12-07T20:57:32Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added to the plan a refactoring of
  `doctor.js` that extracts the naming of a home's skipped files and the memo of one read per home, since the Codex
  check would otherwise repeat both

## Amendments
