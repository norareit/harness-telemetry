---
kind: feature
status: implemented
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
- 2026-12-07T20:59:06Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, added tests the plan did not list,
  of a record without the lines before it, of the context across runs of the CLI and a backfill, and of a last record
  without `thread_token_usage`
- 2026-12-07T20:59:06Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the new tests fail before
  their code: on 0e98d52 `codex.test.js` did not load and the `inputsFor` test of Codex failed, with the other 339
  passing, and on 00dda0a `doctor.test.js` did not load. Two of the doctor tests were themselves wrong, one passing
  `undefined` where the default id then applied and one restoring a file's mode after its removal, and were corrected in
  fbfb1cd with the check
- 2026-12-07T20:59:06Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on 576fcc2, `npm test` in `agent/`
  passed 376 of 376 with none skipped, and the same with `HOME` set to an empty directory
- 2026-12-07T20:59:06Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, verified on 576fcc2 with a copy of
  the `sessions` directory alone of the Codex home of the sandbox, one rollout file of one CLI session, a data directory
  of its own, the other sources disabled and the price table of the test fixtures. The sync stored 14 events for 14
  records, all with a `response_id`, and `doctor`'s `codex sessions` passed. The stored input, cache reads and cache
  writes of 571617 and output and reasoning of 2067 equal the `thread_token_usage` of the last record. A second sync
  stored nothing. That copy holds no subagent, no turn on the `priority` tier and no resumed session, which only the
  fixtures cover. The live installation was not touched
- 2026-12-07T21:03:10Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `a8ffea7` as a full review.
  Returned `S1`, `S2`, `S3`, `S4`, `S5`, `P1`, `C1` and `C2`. Blocking findings: `S1`, `S2`, `S3`, `S4`, `S5`, `C1`,
  `C2`. The findings are in `.reviews/0002-codex-source/review-2026-12-07T210205Z-openai-gpt-6.2-sol.md`. Did not verify
  real subagent, priority-tier or resumed rollouts; the copied CLI rollout did not include them
- 2026-12-07T21:04:14Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, took up `S2`, `S3`, `S4`, `S5`,
  `P1`, `C1` and `C2` of the review of a8ffea7, which it agrees with and which the definition of the orchestrator
  accepts from round 2, and added the fixes to the plan
- 2026-12-07T21:04:14Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `S1`: it needs
  a rollout file reached through hard links, which Codex was not seen to make, and nothing is counted twice, since the
  keys are those of the records. Meeting it would key the resume point by file identity, where an inode reused after a
  deletion could make a run skip the start of a new file, or need more state to rule that out. The human declined the
  same case for Junie in unit 0001. A decline would have the specifier record it as a known limit of the spec and
  qualify requirement 8 by it
- 2026-12-07T21:05:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed, as accepted by the
  definition of the orchestrator, `S2`, `S3`, `S4` and `S5` in 5eb6944, `P1` with the tests in 04cc20b, and `C1` and
  `C2` in 31c45e6. A `usage` that is a list gives no event. `codex sessions` fails on a last total without all six
  counts and on a record's `usage` that is not counts, and names every file that does not reconcile. Records without
  tokens add no pair to `models priced`. The long line of the plan was broken by hand, as `npx agentrite wrap` left it
- 2026-12-07T21:05:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the regression tests fail
  without the fixes on 04cc20b: 6 of 380 failed, the two reader tests with a list as `usage`, three of `codex sessions`
  and one of `models priced`. The stronger CLI test of `P1` passed there, as it pins behavior that already held
- 2026-12-07T21:05:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on 31c45e6, `npm test` in `agent/`
  passed 380 of 380 with none skipped, and the same with `HOME` set to an empty directory. A sync of a new copy of the
  sandbox's Codex `sessions`, set up as before, stored 14 events for 14 records, `codex sessions` passed and a second
  sync stored nothing. The live installation was not touched
- 2026-12-07T22:29:36Z [human] decided the proposed decline of `S1`: declined
- 2026-12-07T22:29:36Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, recorded hard-linked rollout files as
  a known limit of the spec, on the human's decline of `S1` of the review of a8ffea7, and qualified requirement 8's one
  resume point per file by it. The status stays `in-progress`
- 2026-12-07T22:32:49Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `f729c1f` as a delta review
  from `a8ffea7`. Returned `S6`, `P2` and `C3`. Blocking findings: `S6`, `C3`. The findings are in
  `.reviews/0002-codex-source/review-2026-12-07T223215Z-openai-gpt-6.2-sol.md`. Did not verify real subagent,
  priority-tier or resumed rollouts; the copied CLI rollout did not include them
- 2026-12-07T23:06:53Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, took up `S6`, `P2` and `C3` of the
  review of f729c1f, which it agrees with and which the definition of the orchestrator accepts, and added the fixes to
  the plan
- 2026-12-07T23:07:26Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed, as accepted by the
  definition of the orchestrator, `S6` in 7cd66cf, which keeps a rollout's cursor and context under its real path, `C3`
  in e93c3e2 and `P2` in 98c9483
- 2026-12-07T23:07:26Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the regression test of `S6`
  fail without the fix on 402be37: 1 of 381 failed, that test. `npm ci` in `agent/` came first, as `pg` was missing from
  its `node_modules`
- 2026-12-07T23:07:26Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on 98c9483, `npm test` in `agent/`
  passed 381 of 381 with none skipped, and the same with `HOME` set to an empty directory. A sync of a new copy of the
  sandbox's Codex `sessions`, set up as before, stored 14 events for 14 records, `codex sessions` passed and a second
  sync stored nothing. The live installation was not touched
- 2026-12-07T23:07:26Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted a concern outside this unit:
  the Junie source keys its resume point by the listed path too. On 98c9483, a session reached only through a symlink
  that another then replaced was read again from its start and had two cursors, which requirement 8 of unit 0001 does
  not except. Nothing was changed for it
- 2026-12-07T23:09:02Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `07de002` as a delta review
  from `f729c1f`. Returned no findings. Blocking findings: none. The findings are in
  `.reviews/0002-codex-source/review-2026-12-07T230842Z-openai-gpt-6.2-sol.md`. Did not verify real subagent,
  priority-tier or resumed rollouts; the copied CLI rollout did not include them
- 2026-12-07T23:20:07Z [human] set the unit to implemented, on the review at `07de002`. The status is `implemented`

## Amendments
