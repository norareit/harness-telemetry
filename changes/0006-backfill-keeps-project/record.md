---
kind: bug
status: implemented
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
- 2026-12-11T10:46:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, showed the regression tests
  failing without the fix: at `59fe7ca` the Claude Code and OpenCode tests of `agent/test/reread.test.js` failed with
  the project `/p` and `/oc` where `/elsewhere` was stored, and `agent/test/ingest.test.js` failed because
  `src/ingest.js` did not exist. At `40ea889` the dry-run test, the `rehearseAsync` tests and `backfill-dry-run.test.js`
  failed, the last for the missing module
- 2026-12-11T10:46:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the fix and the dry run as
  planned, on `c78eb4d`. The unit suite (`npm test` in `agent/`, 512 tests) and `npm run check-changes` pass on it. The
  check of R4 on a scratch copy of the desktop client's live data directory is not made, it is the human's step of the
  plan
- 2026-12-11T10:49:11Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `5c85362` as a full review.
  Returned `S1`, `S2`, `P1`, `P2`, `C1`, `C2`, `C3`, `C4` and `C5`. Blocking findings: `S1`, `S2`, `C1`, `C2`, `C3`,
  `C4`, `C5`. The findings are in
  `.reviews/0006-backfill-keeps-project/review-2026-12-11T104823Z-openai-gpt-6.2-sol.md`. Did not verify R4 on the
  desktop client.
- 2026-12-11T10:51:15Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S1`, `S2`, `P1`, `P2`,
  `C1`, `C2`, `C3`, `C4` and `C5`, by the definition of the orchestrator and not by a decision of the human, and fixed
  them in `20fb2bc`. The dry run reads a temporary copy of the store, so the installation is never opened (`S1`, `C5`),
  compares each key's final payload with its initial one (`S2`) and shares `loadConfiguredPricing` with the sync (`C4`).
  `LocalStore.rehearseAsync` and `recordInOutbox` were removed as unneeded, and the plan was changed to say so. Added
  tests for a missing data directory, a store of an older schema and a key read twice, and the archive and `priced_at`
  assertions of `P1`. Renamed the one-character names, removed the em dashes and wrapped the long lines of the lines the
  unit touched, and ticked the boxes of the plan. `npm test` in `agent/` (512 tests) and `npm run check-changes` pass on
  `20fb2bc`. The review of `5c85362` is not of this tree, so the unit needs a new review
- 2026-12-11T10:53:04Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `e86870b` as a delta review
  from `5c85362`. Returned `P3`, `C1` and `C6`. Blocking findings: `C1`, `C6`. The findings are in
  `.reviews/0006-backfill-keeps-project/review-2026-12-11T105235Z-openai-gpt-6.2-sol.md`. Did not verify R4 on the
  desktop client.
- 2026-12-11T10:53:35Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `P3`, `C1` and `C6` of
  the delta review of `e86870b`, by the definition of the orchestrator and not by a decision of the human, and fixed
  them in `1521ac0`. The plan no longer says the dry run holds a write transaction on the store (`P3`). The tests of
  `reread.test.js` name the test context `context` (`C1`). `summarize` is exported and unit-tested for a new key,
  changed keys with their field counts and an unchanged final payload (`C6`). `npm test` in `agent/` (515 tests) passes
  on `1521ac0`. The unit needs a new review
- 2026-12-11T10:54:26Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `45ce9a7` as a delta review
  from `e86870b`. Returned no findings. Blocking findings: none. The review is in
  `.reviews/0006-backfill-keeps-project/review-2026-12-11T105409Z-openai-gpt-6.2-sol.md`. Did not verify R4 on the
  desktop client.
- 2026-12-11T11:03:38Z [Claude Code, anthropic/claude-fable-5-2] made the check of R4 on the desktop client. The
  human decided that it counts as the check the plan assigns to the human. With the code of `4b029da`, on
  a scratch copy of the live data directory taken while the sync service was inactive, `backfill --dry-run` reported
  `would record new=59 changed=0 unchanged=60646` with no `fields:` line and left the copy's `state.sqlite` byte for
  byte the same. After `backfill --no-ship` on the copy, none of the 68304 events stored before it had a different
  `project` and none was missing. The new events are of sessions that ran after the last live sync. The live data
  directory was only read. Ticked the box of the check in the plan
- 2026-12-11T11:03:50Z [human] set the unit to implemented, on the review at `45ce9a7`. The status is `implemented`

## Amendments
