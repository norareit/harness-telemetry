---
kind: feature
status: implemented
timestamp: 2026-12-28T09:38:50Z
supersedes:
---

# Variant runs in a project of their own

## Log

- 2026-12-28T09:38:58Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who ran many variants of two units of one project to compare models and wants that usage, which now counts as
  work on the project, under a project of its own. The kind is a feature, since the move needs decisions: the home and
  the label say what a variant run is and not the branch, the labels and the reads move with the events, as an exception
  to the rule that a label never changes, and the target is a text and no repository root. The human decided that the
  labels move and allowed read-only counts on the outbox of the device, whose figures the context holds. Asked whether
  the unit covers one project or the variant homes of every project, the human answered yes, which the spec reads as the
  recommended one project per run. The spec has 1,654 words. The status is `draft`
- 2026-12-28T09:45:09Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, the human confirmed that the unit
  covers one source project per run, as the spec holds, so the spec stays as written. The spec has 1,654 words. The
  status stays `draft`
- 2026-12-28T10:05:37Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `a27086a`. Returned `F1`, `F2`, `F3`, `F4`, `F5`, `F6`, `F7` and `F8`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/spec-review-2026-12-28T100502Z-openai-gpt-6.3-astra.md`. Could
  not independently verify the live outbox figures, the distribution of sessions and branches in those runs or the prior
  conversation with the maintainer.
- 2026-12-28T10:09:04Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the spec
  review at `a27086a`, at the request of the human, who asked for its findings to be processed. Three are fixed in the
  wording. F3: R1 and R7 say that a session counts by what is stored and not by what one run moved, so that an event, a
  label or a read stored later for a session moved before moves on the next run. F7: the decision on the branch names
  the harnesses that store none, Junie and Antigravity, and no longer says that OpenCode stores none. F8: the context
  and the decision on the reads name the table of the files read most as what selects by a read's project. F1, F2, F4,
  F5 and F6 wait for the human's decision. The spec has 1,721 words, against 1,654. The status stays `draft`
- 2026-12-28T10:14:15Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, revised the spec on the human's
  decisions on the five open findings of the spec review at `a27086a`, each as recommended. F1 is fixed: the new R12 has
  a stored read keep its project when it is read again, as a stored event does, for every read, and R11 and the
  decisions follow. Not moving the reads was the alternative and is rejected. F2, F4, F5 and F6 are recorded as
  limitations among the decisions: among labels of one time the role shown may change, and a session read from more than
  one home, a target inside a repository that is not its root, and a home filed under both projects over time are
  outside the supported usage. R5 and R9 refer to them. The spec has 2,125 words, against 1,721, and against the 1,654
  the human last accepted, which is under the half more at which a revision stops. The status stays `draft`
- 2026-12-28T10:18:19Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `7f9aaae` as a delta from `a27086a`. Returned `F9` and `F10`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/spec-review-2026-12-28T101800Z-openai-gpt-6.3-astra.md`. Could
  not independently verify which harnesses ran on the device or the human decisions reported in the new log entries.
- 2026-12-28T10:19:17Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the delta
  spec review at `7f9aaae`, at the request of the human. Both new findings are fixed in the wording. F9: R5 promises the
  unit, variant and role of before the move only where a run moves a session of which nothing was moved before, and a
  new decision says that records stored later for a moved session are divided, once moved, by the rule over all labels
  of the session, as they would have been had the session never been split. F10: the decision on labels of one time no
  longer says that no order of the two is recorded, since the trace holds the order of its lines, and says that a stored
  label holds only its time. The spec has 2277 words, against 2,125. The status stays `draft`
- 2026-12-28T10:20:32Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `e671055` as a delta from `7f9aaae`. No findings. The review is in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/spec-review-2026-12-28T102018Z-openai-gpt-6.3-astra.md`.
- 2026-12-28T10:21:31Z [human] approved the spec. The status is `approved`
- 2026-12-28T10:25:54Z [Claude Code, anthropic/claude-opus-5-6] as the planner, wrote `plan.md`. The command moves the
  usage on the server first, labels before events, and then in the local store, so that no event names a missing label
  and a run that stopped is completed by running it again. The planner tried the order on the server in the throwaway
  Postgres of the tests, on made-up data of the size of the live move. `npm test` in `agent/` passes at `3f2533f` with
  826 tests. The status stays `approved`
- 2026-12-28T10:26:28Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-28T10:31:28Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, added to the plan two cases of the
  command's tests: an archive line that cannot be parsed refuses the run with an error that names its file and line, and
  a `--data-dir` without a store refuses. The comment in `sink-postgres.js` that says a stored label never changes is
  corrected with the two the plan names
- 2026-12-28T10:32:39Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, built the unit as planned. At
  `7302d86`, `npm test` in `agent/` passes with 847 tests and none skipped, `npm run check-changes` passes and
  `git diff origin/master -- server` is empty. The move was run only on made-up data of a few records in temporary
  directories and the throwaway Postgres of the tests, not at the size of the live data and not on the live installation
  or its data, which were not touched. The status stays `in-progress`
- 2026-12-28T10:36:20Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `c078111` for merging as a
  full review. Returned `S1`, `S2`, `S3`, `S4`, `P1`, `C1`, `C2` and `C3`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T103537Z-openai-gpt-6.3-astra.md`. All 847
  tests passed with none skipped. Did not verify live counts, earlier runs or the planner’s timings.
- 2026-12-28T10:36:32Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `c078111` for merging as a
  full review. Returned `S1`, `S2`, `S3`, `S4`, `S5`, `P1`, `C1` and `C2`. The agent suite passed 847 tests with none
  skipped and `npm run check-changes` passed. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T103618Z-openai-gpt-6.2-sol.md`. Did not verify
  the live data, live-scale timings or macOS execution.
- 2026-12-28T10:37:14Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `c078111` into one. Returned `S1`, `S2`, `S3`, `S4`, `S5`, `S6`, `S7`, `P1`, `P2`, `C1`, `C2` and `C3`. Blocking
  findings: `S1`, `S2`, `S3`, `S4`, `S5`, `S6`, `C1`, `C2`. The merged review is
  `.reviews/0032-variant-runs-in-a-project-of-their-own/merged-2026-12-28T103714Z-anthropic-claude-sonnet-5-6.md`, of
  the source reviews `review-2026-12-28T103537Z-openai-gpt-6.3-astra.md` and
  `review-2026-12-28T103618Z-openai-gpt-6.2-sol.md`
- 2026-12-28T10:39:02Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `S1`, `S2`, `S3`, `S4`,
  `S5`, `S6`, `S7`, `P1`, `P2`, `C1`, `C2` and `C3` of the review of `c078111`, as the definition of the orchestrator
  accepts the findings the implementer agrees with, not as a decision of the human, and added their work to the plan.
  `P2` is settled in the plan, which now says how `rewriteEvents` differs from before
- 2026-12-28T10:40:56Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `S1`, `S2`,
  `S3`, `S4`, `S5` and `S6`: at `dcab7a0`, without the fix, `agent/test/move-variants.test.js` failed in 8 tests: those
  of the run without `--apply`, of the earlier hash and unreadable line, of the write-ahead log, of the archive that
  cannot be listed, of the queue, of the sync time, of the third project and of the event that is not in the store
- 2026-12-28T10:40:57Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C1` and `C2`:
  none, no test of the suite reads names or line lengths
- 2026-12-28T10:40:57Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `P1`: none, the
  finding is a gap in a test, which now compares `usage_scenario` too
- 2026-12-28T10:40:57Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, applied the findings of the review
  of `c078111`, `S7` and `C3` in `README.md`. The move now also refuses while more events or reads are queued than one
  sync ships, and with `--apply` where the server does not agree with the store, two refusals that requirement 8 of the
  spec does not name. The queue is counted before the sync that follows, whose own extraction can queue more: a moved
  record that was not shipped yet could then wait for a later sync. At `6fee049`, `npm test` in `agent/` passes with 853
  tests and none skipped. The move was not run on the live data. The status stays `in-progress`
- 2026-12-28T10:43:21Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `7e274be` for merging as a
  delta review from `c078111`. Returned `S1`, `S2`, `S4` and `S8`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T104245Z-openai-gpt-6.3-astra.md`. All 853
  tests passed with none skipped. Reproduced the eight failures at `dcab7a0`. Did not verify live data, live-scale
  timings or macOS execution.
- 2026-12-28T10:43:24Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `7e274be` for merging as a
  delta review from `c078111`. Returned `S2` and `S4`. All 853 agent tests passed with none skipped and
  `npm run check-changes` passed. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T104323Z-openai-gpt-6.2-sol.md`. Did not verify
  the live data, live-scale timings or macOS execution.
- 2026-12-28T10:43:50Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `7e274be` into one. Returned `S1`, `S2`, `S4` and `S8`. Blocking findings: `S1`, `S2`, `S4`. The merged review is
  `.reviews/0032-variant-runs-in-a-project-of-their-own/merged-2026-12-28T104349Z-anthropic-claude-sonnet-5-6.md`, of
  the source reviews `review-2026-12-28T104245Z-openai-gpt-6.3-astra.md` and
  `review-2026-12-28T104323Z-openai-gpt-6.2-sol.md`
- 2026-12-28T10:44:50Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `S1`, `S2`, `S4` and `S8`
  of the review of `7e274be`, as the definition of the orchestrator accepts the findings the implementer agrees with,
  not as a decision of the human, and added their work to the plan
- 2026-12-28T10:46:46Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `S1`, `S2`, `S4`
  and `S8`: at `8b7303e`, without the fix, `agent/test/move-variants.test.js` and `agent/test/scripts.test.js` failed in
  4 tests: those of a record without a line in its archive (`S1`), of the move with a long queue (`S2`), of the sync
  time of a label (`S4`) and of a retag with an archive that cannot be listed (`S8`)
- 2026-12-28T10:46:46Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, applied the findings of the review
  of `7e274be`. The move now ships the queued events and reads that are not on the server, and the refusal for a long
  queue is gone. Of the two refusals that requirement 8 of the spec does not name, the one for a server that does not
  agree with the store remains, and one for a record to move without a line in its archive is new. Two tests that used
  one server for two rounds now use one for each, since the move adds rows to it. At `3fa24c3`, `npm test` in `agent/`
  passes with 856 tests and none skipped. The move was not run on the live data. These fixes were not reviewed. The
  status stays `in-progress`
- 2026-12-28T10:48:43Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `fd4b03a` for merging as a
  delta review from `7e274be`. Returned `S9`, `C4` and `C5`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T104812Z-openai-gpt-6.3-astra.md`. All 856
  tests passed with none skipped. Reproduced the four failures at `8b7303e`. Did not verify live counts, live-scale
  timings or macOS execution.
- 2026-12-28T10:48:53Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `fd4b03a` for merging as a
  delta review from `7e274be`. Returned `S9`, `S10` and `P3`. All 856 agent tests and `npm run check-changes` passed.
  The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T104852Z-openai-gpt-6.2-sol.md`. Did not verify
  the live data, live-scale timings or macOS execution.
- 2026-12-28T10:49:17Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `fd4b03a` into one. Returned `S9`, `S10`, `P3`, `C4` and `C5`. Blocking findings: `S9`, `S10`, `C4`. The merged
  review is
  `.reviews/0032-variant-runs-in-a-project-of-their-own/merged-2026-12-28T104917Z-anthropic-claude-sonnet-5-6.md`, of
  the source reviews `review-2026-12-28T104812Z-openai-gpt-6.3-astra.md` and
  `review-2026-12-28T104852Z-openai-gpt-6.2-sol.md`
- 2026-12-28T10:55:20Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec on the human's
  decision on `S9` and `S10` of the merged review of `fd4b03a`, after the run ended out of repeats. Three rounds of
  review each found states of the store and the server that the supported usage did not exclude, since R3 and R5 are
  written without a condition on them. The supported usage now names a fourth case outside it: a store and a server that
  do not agree when the command runs, with what agreeing means. `S9`, a server restored from a dump older than what the
  store shipped, and `S10`, an event the server holds that the store still has queued, with a cost corrected on the
  server by hand, are such states, so both are proposed for decline as outside the supported usage. No requirement
  changes, and what the command already does for such states stays. `C4`, `P3` and `C5` are left to the implementer. The
  spec has 2359 words, against 2,277
- 2026-12-28T10:55:20Z [human] decided the proposed decline of `S9`: declined
- 2026-12-28T10:55:20Z [human] decided the proposed decline of `S10`: declined
- 2026-12-28T11:41:10Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `P3`, `C4` and `C5` of
  the review of `fd4b03a`, as the definition of the orchestrator accepts the findings the implementer agrees with, not
  as a decision of the human. Also added to the plan what the correction of the spec asks of the documentation: a sync
  before the move and the fourth case outside the supported usage
- 2026-12-28T11:41:56Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C4` and `C5`:
  none, `C4` is a name, which no test of the suite reads, and `C5` is the wording of a test whose assertions hold as
  before
- 2026-12-28T11:41:56Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, applied `P3`, `C4` and `C5`, and
  in `README.md` and the header of `move-variants.mjs` the sync before the move and the fourth case outside the
  supported usage. `a1d760e` holds only the first of the notes in `plan.md` and the entry of acceptance: a failed edit
  left out the rest, and it was committed while the suite could not run, the sandbox lacking the dependencies of
  `agent/`. `5af4f84` holds the rest. At `5af4f84`, after `npm ci` in `agent/`, `npm test` passes with 856 tests and
  none skipped. The move was not run on the live data. These changes were not reviewed. The status stays `in-progress`
- 2026-12-28T11:43:11Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `923e533` for merging as a
  delta review from `fd4b03a`. Returned `P4` and `C6`. The findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T114246Z-openai-gpt-6.3-astra.md`. All 856
  tests passed with none skipped. Did not verify live data, live-scale timings or macOS execution.
- 2026-12-28T11:43:12Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `923e533` for merging as a
  delta review from `fd4b03a`. Returned `S11` and `P4`. All 856 agent tests and `npm run check-changes` passed. The
  findings are in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T114311Z-openai-gpt-6.2-sol.md`. Did not verify
  live counts, timings or macOS execution.
- 2026-12-28T11:43:35Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `923e533` into one. Returned `P4` and `C6`. Blocking findings: none. The merged review is
  `.reviews/0032-variant-runs-in-a-project-of-their-own/merged-2026-12-28T114335Z-anthropic-claude-sonnet-5-6.md`, of
  the source reviews `review-2026-12-28T114246Z-openai-gpt-6.3-astra.md` and
  `review-2026-12-28T114311Z-openai-gpt-6.2-sol.md`
- 2026-12-28T11:44:14Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `P4` and `C6` of the
  review of `923e533`, as the definition of the orchestrator accepts the findings the implementer agrees with, not as a
  decision of the human, and applied both in documentation: `README.md` and the header of `move-variants.mjs`. Neither
  needs a regression run. At `cdbbb6b`, `npm test` in `agent/` passes with 856 tests and none skipped. The move was not
  run on the live data. These changes were not reviewed. The status stays `in-progress`
- 2026-12-28T11:45:03Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `7d43df6` for merging as a
  delta review from `923e533`. Verified the corrections of `P4` and `C6`. No findings. All 856 agent tests and
  `npm run check-changes` passed. The review is in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T114502Z-openai-gpt-6.2-sol.md`. Did not verify
  live counts, timings or macOS execution.
- 2026-12-28T11:45:12Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `7d43df6` for merging as a
  delta review from `923e533`. No findings. The review is in
  `.reviews/0032-variant-runs-in-a-project-of-their-own/review-2026-12-28T114453Z-openai-gpt-6.3-astra.md`. All 856
  tests passed with none skipped. Verified the two sync messages with throwaway Postgres. Did not verify live data,
  live-scale timings or macOS execution.
- 2026-12-28T11:45:25Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `7d43df6` into one. No findings. Blocking findings: none. The merged review is
  `.reviews/0032-variant-runs-in-a-project-of-their-own/merged-2026-12-28T114525Z-anthropic-claude-sonnet-5-6.md`, of
  the source reviews `review-2026-12-28T114453Z-openai-gpt-6.3-astra.md` and
  `review-2026-12-28T114502Z-openai-gpt-6.2-sol.md`
- 2026-12-28T13:11:10Z [human] set the unit to implemented, on the review at `7d43df6`. The status is `implemented`

## Amendments
