---
kind: feature
status: in-progress
timestamp: 2026-12-12T13:14:04Z
---

# 0019 Name the homes that hold events and are not listed

## Log

- 2026-12-12T13:14:04Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec at the human's request,
  after three sandbox homes on the desktop client were found to be missing from the configuration. The status is `draft`
- 2026-12-12T13:54:45Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed `spec.md` and `record.md`
  at `eea53c4` as a full review. Returned `F1`. The findings are in
  `.reviews/0019-unlisted-homes/spec-review-2026-12-12T135401Z-google-gemini-4-neon.md`. Could not check the live
  desktop client state cited in the spec
- 2026-12-12T13:57:47Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on the human's decision on the finding
  of the spec review of `eea53c4`, revised `spec.md`. `F1`, accepted: what a sync would record is what counts as an
  event, the remainder of an OpenCode 2 session included, in requirement 2, a test in requirement 10 and the decision
  that events decide, which no longer refers to how "extra homes" counts. The status stays `draft`
- 2026-12-12T13:59:35Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed `spec.md` and `record.md`
  at `b542a21` as a delta review from `eea53c4`. Verified `F1` of `eea53c4` as corrected. Returned no findings. The
  review is in `.reviews/0019-unlisted-homes/spec-review-2026-12-12T135847Z-google-gemini-4-neon.md`. Could not check
  the live desktop client state cited in the spec
- 2026-12-12T14:00:11Z [human] approved the spec. The status is `approved`
- 2026-12-12T14:04:41Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against `556115e`. The
  status stays `approved`
- 2026-12-12T14:05:18Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-12T14:06:14Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added two tests to `plan.md` and
  `agent/test/unlisted-homes.test.js`: a hard link to a file a listed home holds, and a database that cannot be read
  beside a readable transcript
- 2026-12-12T14:07:21Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added to `plan.md` a passing
  detail of its own, and its test, for entries that resolve to no home, as a `*` that matches nothing: the planned
  detail would have ended without a directory. The test was run before the fix, on the uncommitted implementation, and
  failed

## Amendments
