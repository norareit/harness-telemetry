---
kind: feature
status: implemented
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
- 2026-12-12T14:08:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw the new tests fail before the
  check existed: on the tree committed as `fa172c6`, `npm test` reported 590 passing and 16 failing, the 14 tests of
  `unlisted-homes.test.js`, the registry test and the test through the entry point
- 2026-12-12T14:08:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, changed the expected paths in
  `unlisted-homes.test.js` to what `doctor` words: with an empty `HOME`, 3 of its 15 tests failed, because the
  shortening of paths to `~` that the other checks already use turns `/tmp/x` into `~/tmp/x` there. That shortening is
  left as it was
- 2026-12-12T14:08:05Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, noted two limits of the check's
  counts. It counts per file, as "extra homes" does, so events that two files of an unlisted home hold under one key
  count twice. A copy, not a hard link, of input a sync already reads is counted, although listing it may add no new
  event
- 2026-12-12T14:08:06Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran on `e1dc738`: `npm test` in
  `agent/` (607 passing), `env HOME= node --no-warnings --test test/unlisted-homes.test.js` (15 passing),
  `node --no-warnings --test test/cli.test.js` (15 passing) and `npm run check-changes` (exit 0). Nothing was run
  against the live installation
- 2026-12-12T14:13:34Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `3f220aa` as a full review.
  Returned `S1`, `S2`, `S3`, `C1`, `C2`, and `C3`. Blocking findings: `S1`, `S2`, `S3`, `C1`, `C2`, `C3`. The findings
  are in `.reviews/0019-unlisted-homes/review-2026-12-12T141224Z-openai-gpt-6.2-sol.md`. Did not verify the live desktop
  client state or the local test order before the uncommitted empty-expansion fix.
- 2026-12-12T14:14:42Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S1`, `S2`, `C1`, `C2`
  and `C3` of the review of `3f220aa`, by the definition of the orchestrator, and added their fixes to `plan.md` under
  "Review fixes"
- 2026-12-12T14:14:42Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `S3`:
  requirement 7 says that the check writes no event, no resume point and no configuration, and it writes none. The data
  directory and an empty `state.sqlite` come from `doctor`'s start-up, which opens the store before any check, for
  `--only` with every check name, and did so before this unit. Under the supported usage, a device whose homes are
  listed, the directory is normally there already
- 2026-12-12T14:15:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `S1` and `S2`. On the tree
  committed as `e51faad`, the tests without the fix, `npm test` reported 608 passing and 2 failing: two unlisted homes
  holding one file, and a Junie log that a listed home holds and does not read. The third new test, of such a log that
  stays with an earlier listed home, passed there, as it pins behavior
- 2026-12-12T14:15:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `C1`, `C2` and `C3`: the
  walk and the real path are now those of `homes.js`, the failing detail and the test header hold no em dash, and the
  fixtures and results of the new tests have full names
- 2026-12-12T14:15:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran on `5d693ff`: `npm test` in
  `agent/` (610 passing), `env HOME= node --no-warnings --test test/unlisted-homes.test.js` (18 passing),
  `node --no-warnings --test test/cli.test.js` (15 passing), `npm run check-changes` (exit 0) and
  `git diff --check 556115e`. Nothing was run against the live installation
- 2026-12-12T16:22:24Z [human] decided the proposed decline of `S3`: declined
- 2026-12-12T16:24:19Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `bc2a4b0` as a delta review
  from `3f220aa`. Verified the corrections of `S1`, `S2`, `C1`, `C2`, and `C3`; `S3` was declined by the human. Returned
  `S4`. Blocking findings: `S4`. The findings are in
  `.reviews/0019-unlisted-homes/review-2026-12-12T162350Z-openai-gpt-6.2-sol.md`. Did not check live device data.
- 2026-12-12T16:24:48Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S4` of the review of
  `bc2a4b0`, by the definition of the orchestrator, and added its fix to `plan.md` under "Review fixes"
- 2026-12-12T16:25:03Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `S4`. On the tree committed
  as `b5aae7b`, the test without the fix, `npm test` reported 610 passing and 1 failing, the new test of a Junie log
  that the first listed home holding it cannot read
- 2026-12-12T16:25:03Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran on `a4b326c`: `npm test` in
  `agent/` (611 passing), `env HOME= node --no-warnings --test test/unlisted-homes.test.js` (19 passing),
  `node --no-warnings --test test/cli.test.js` (15 passing), `npm run check-changes` (exit 0) and
  `git diff --check 556115e`. Nothing was run against the live installation
- 2026-12-12T16:26:08Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `b9e78cf` as a delta review
  from `bc2a4b0`. Verified `S4` as corrected. Returned no findings. Blocking findings: none. The findings are in
  `.reviews/0019-unlisted-homes/review-2026-12-12T162548Z-openai-gpt-6.2-sol.md`. Did not check live device data.
- 2026-12-12T16:27:14Z [human] set the unit to implemented, on the review at `b9e78cf`. The status is `implemented`

## Amendments
