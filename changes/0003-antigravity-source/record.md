---
kind: feature
status: implemented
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
- 2026-12-07T23:33:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on 7460841, `npm test` in `agent/`
  passed 419 of 419 with none skipped, and the same with `HOME` set to an empty directory
- 2026-12-07T23:33:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, removed from the plan the
  verification on a copy of a real Antigravity home, since no environment within reach holds a conversation: the
  `antigravity-cli` directory of this sandbox has an empty `conversations` and a summaries database without rows. The
  check of requirement 15 is left to the human before the change is put to use. On 7460841, a sync and
  `antigravity conversations` on a copy of that directory without the login gave no event and passed, and its
  `conversation_summaries` table has the three columns the agent reads. No real conversation database or generation was
  read, so the decoding is verified only on blobs the tests encode
- 2026-12-07T23:33:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted a concern for that check:
  the decoder refuses, as the plan says, a varint above the safe integers, a negative integer field included. Should a
  real model call hold one beside its usage, its row would not count as a model call and `antigravity conversations`
  would pass without it. So the check of a real home has to compare its counts of model calls and events with the rows
  of `gen_metadata`, and not only see that it passes
- 2026-12-07T23:33:39Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted a concern outside this unit:
  the OpenCode source checks a home's `-wal` and `-shm` beside the path it opens, but SQLite follows a link and reads
  those beside the target, as a run on a throwaway database showed. A home whose `opencode.db` is a link to a database
  inside it is not checked at the target. Nothing was changed for it
- 2026-12-07T23:37:28Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `fa96acf` as a full review.
  Returned `S1`, `S2`, `S3`, `P1` and `C1`. Blocking findings: `S1`, `S2`, `S3`, `C1`. The findings are in
  `.reviews/0003-antigravity-source/review-2026-12-07T233651Z-openai-gpt-6.2-sol.md`. Did not verify R15 against a copy
  of a real conversation.
- 2026-12-07T23:38:35Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, took up `S1`, `S2`, `S3`, `P1` and
  `C1` of the review of fa96acf, which it agrees with and which the definition of the orchestrator accepts, and added
  the fixes to the plan. For `P1` it takes the review's first way, saying in the plan what the count is
- 2026-12-07T23:39:07Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed, as accepted by the
  definition of the orchestrator, `S1`, `S2` and `S3` in e1119cd, and `P1` and `C1` in 8d01da4. A conversation's
  watermark is kept under the device and inode of its database, which hard links share. A varint above the safe integers
  fails only where it is read, which settles the concern noted above for a negative field of a model call. A row whose
  model name does not decode gives no event, and `antigravity conversations` still names it. The plan says what the
  count of `extra homes` is, the Antigravity watermark has a `kv` row of its own in the README, and the check's detail
  has no em dash
- 2026-12-07T23:39:07Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the regression tests fail
  without the fixes on ea6b582: 6 of 423 failed, the tests of hard links, of the unused large number, of the model name
  that does not decode and of the large varint in the decoder, and the two tests that expect a watermark under the
  file's identity
- 2026-12-07T23:39:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on 8d01da4, `npm test` in `agent/`
  passed 423 of 423 with none skipped, and the same with `HOME` set to an empty directory. No real conversation database
  was read
- 2026-12-07T23:40:10Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `b2d5da9` as a delta review
  from `fa96acf`. Returned `S4`. Blocking findings: `S4`. The findings are in
  `.reviews/0003-antigravity-source/review-2026-12-07T233950Z-openai-gpt-6.2-sol.md`. Did not verify R15 against a copy
  of a real conversation.
- 2026-12-07T23:40:30Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, took up `S4` of the review of
  b2d5da9, which it agrees with and which the definition of the orchestrator accepts, and added the fix to the plan
- 2026-12-07T23:40:41Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed, as accepted by the
  definition of the orchestrator, `S4` in 6b22223: a varint above 64 bits makes its message one that does not decode,
  and the ten bytes of a negative number are still accepted
- 2026-12-07T23:40:41Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the regression tests of `S4`
  fail without the fix on e73d65e: 2 of 424 failed, the test of the generation with such a number and that of the
  decoder's refusals. On 6b22223, `npm test` in `agent/` passed 424 of 424 with none skipped, and the same with `HOME`
  set to an empty directory. No real conversation database was read
- 2026-12-07T23:41:35Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `8744672` as a delta review
  from `b2d5da9`. Returned no findings. Blocking findings: none. The findings are in
  `.reviews/0003-antigravity-source/review-2026-12-07T234118Z-openai-gpt-6.2-sol.md`. Did not verify R15 against a copy
  of a real conversation.
- 2026-12-08T00:41:08Z [Claude Code, anthropic/claude-opus-5-5] verified requirement 15 on the desktop client, at the
  human's request, on 8744672 in a worktree apart from the project: copies of the conversations directory and the
  summaries database of the desktop client's Antigravity home and of three sandbox homes, the logins left out, synced
  with `sync --no-ship` into a throwaway config and data directory. It stored 101 events of 7 conversations, all
  `google/gemini-4-hydrogen`, priced from the table, with unique keys and no negative counter; 92 read from the cache,
  91 of them more than their input. `antigravity conversations` passed on each copy, counting 8 conversations, 105 rows
  with a model call, 101 events and 4 rows without token counters over the four, as the spec gives; `extra homes`
  passed, and a second sync stored nothing. The copies and the worktree were removed, and the live installation was not
  touched
- 2026-12-08T00:43:07Z [human] set the unit to implemented, on the review at `8744672`. The status is `implemented`

## Amendments
