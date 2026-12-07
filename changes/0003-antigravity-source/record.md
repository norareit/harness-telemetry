---
kind: feature
status: in-progress
timestamp: 2026-12-04T12:32:05Z
---

# Read Antigravity CLI usage

## Log

- 2026-12-04T12:32:05Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec from `agy` 1.5.23's
  data on the desktop client, a single conversation. It holds open points to settle from conversations the maintainer
  runs before approval. The status is `draft`
- 2026-12-06T18:07:32Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, held the spec against
  `docs/harness-checklist.md` and added a section that names where each item is answered. Requirement 5's fallback time
  and requirement 8's watermark now give the same values on a re-read, and where `agy` keeps its login is a new open
  point. The status stays `draft`
- 2026-12-07T17:12:56Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, settled the open points from the
  conversations run on the desktop client and in the sandbox homes, and removed the section. The input tokens are taken
  as reported, since they exclude the cache reads, the key is the response id, the step comes from the generation's own
  step index, and a model call without token counters gives no event. Subagents and models other than Gemini move to
  unit 0009, and compaction and retention are known limits. The status stays `draft`
- 2026-12-07T17:19:30Z [human] approved the spec. The status is `approved`
- 2026-12-07T23:27:45Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan against the tree of the
  unit's branch. The decoder of the wire format, the reader and the `doctor` check get commit points of their own, each
  after that of its tests, and the vendor of a model moves out of the Junie source to be shared. The field 20 entries
  are read as the string map `custom_metadata` that the descriptors in the `agy` binary declare, and the watermark
  re-reads a conversation when its `last_modified_time` differs from the stored one, since the column's format is not
  documented. The status stays `approved`
- 2026-12-07T23:28:22Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-07T23:28:39Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added to the plan the change of
  one import in `junie.test.js`, which took `providerFromModel` from the Junie source, so the plan's refactoring could
  not leave every test file unchanged
- 2026-12-07T23:31:13Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added tests the plan did not list:
  of a time held only in the write-ahead log of the summaries, of views in place of the tables, of a linked database
  inside a home whose own `-wal` leads out of it, and of a file named `.db` and a missing root
- 2026-12-07T23:32:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the new tests fail before
  their code: on 1ff7f32 `antigravity.test.js` and `protobuf.test.js` did not load and the `inputsFor` test of
  Antigravity failed, with the other 381 passing
- 2026-12-07T23:32:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, had a home's database,
  conversation or summaries, checked at its real path, since SQLite follows a link and opens the `-wal` and `-shm`
  beside the target, which a check at the link's path does not see
- 2026-12-07T23:32:47Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, changed the plan of the `doctor`
  work: added a refactoring that shares the wording of a home's skipped file, and left out the memoised `agScan()` and
  the check's read of the summaries, since one check uses the scan and the summaries give only a project, which no count
  depends on
- 2026-12-07T23:32:58Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, did not memoise a home's
  Antigravity read with `oncePerHome` as the plan said, since only `extra homes` reads it. Saw the tests of the check
  fail before it: on bf353ad 8 of 419 failed, those tests and the count of checks

## Amendments
