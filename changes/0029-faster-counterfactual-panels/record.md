---
kind: feature
status: implemented
timestamp: 2026-12-24T14:38:16Z
supersedes:
---

# Faster counterfactual panels

## Log

- 2026-12-24T14:39:21Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who left item 1 of "Beyond the request" of unit 0027 out of that unit and asked for it as a unit of its own:
  the three panels of `harness-usage` that compare scenarios each read the whole of `usage_scenario`, as measured on the
  server on 2026-12-24 with `EXPLAIN ANALYZE`, reading only. The kind is a feature, since nothing fails and the unit
  keeps the dashboard from slowing down as usage is added. The spec has sums stored per hour and kept by the database,
  and bounds of 0.5 seconds that are chosen and not yet achieved. Nothing further was measured for it. Unit 0027 is
  `draft`, so the two migrations are not ordered yet. The status is `draft`
- 2026-12-26T14:39:59Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `780fd054dd4d8f5e436f6c8618c96901b6eff2fb`. Returned `F1`, `F2`, `F3`, `F4`, `F5`, `F6`, `F7`, `F8`, `F9` and `F10`
  in `.reviews/0029-faster-counterfactual-panels/spec-review-2026-12-26T143920Z-openai-gpt-6.3-astra.md`. Could not
  independently verify the server data, settings, plans, timings or concurrent execution in Grafana.
- 2026-12-26T14:43:26Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the spec
  review at `780fd054`, at the request of the human, who asked for its findings to be processed and to hear which need a
  decision. Fixed, as corrections of fact that leave no choice: F4, requirement 4 says that the first bucket carries the
  start of the range in whole seconds, as now; F5, requirement 10 no longer says that a sync fails as a whole, since its
  statements commit one by one; F6, the tests of requirement 14 run in the Postgres that the suite starts for itself
  since unit 0027, and none is skipped; F7, unit 0027 is `implemented`, so this unit's migration comes after its
  migration 007, and the memory settings are the site's by its requirement 12; F8, an event gets up to one scenario row
  for each configured scenario; F9, requirement 1 names the two times that were measured and what was not timed; F10,
  requirement 12 and the decision on the order of the migrations name no path. F1, F2 and F3 are open for the human to
  decide. The spec has 2,863 words, against 2,740. The status stays `draft`
- 2026-12-26T14:49:53Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the spec
  review at `780fd054`, as the human decided on its three open findings. F1 is recorded as a limitation: requirement 7
  covers syncs that share no event key, and for an event that two devices both ship the sums equal the join of the rows
  as they are stored in the end. F2 is fixed in requirement 3 without a change to the queries: rows that tie may come in
  any order, and panel 42 may show any of a project's cheapest scenarios. F3 is fixed in requirement 1 with the
  conditions of unit 0027: ranges that end at the newest event of the copy, the memory settings of the example, and a
  warm cache. The human declined items 1 to 4 of "Beyond the request", which stay as written, and allowed one count on
  the live database, reading only: 4,320 combinations of hour, device, harness, model, project and billing in 162,502
  events, some 78,000 sums with 18 scenarios, which the decision on the bounds now holds. The spec has 3,293 words,
  against 2,740 at first, which the human has not yet accepted. The status stays `draft`
- 2026-12-26T14:54:29Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `61d46133895445afd5eba6f4363a6e6502865ef7` as a delta from `780fd054dd4d8f5e436f6c8618c96901b6eff2fb`. Returned `F10`,
  `F11` and `F12` in
  `.reviews/0029-faster-counterfactual-panels/spec-review-2026-12-26T145401Z-openai-gpt-6.3-astra.md`. Could not
  independently verify the live counts, memory settings, cache behavior or timings.
- 2026-12-26T14:55:28Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the delta
  spec review at `61d46133`, at the request of the human, who asked for its findings to be processed. All three are
  minor and fixed. F10: requirement 12 no longer bars reserializing the dashboard's file, which the project's
  `AGENTS.md` already does, and says only that the dashboard changes in the queries of panels 40, 41 and 42 alone. F11:
  requirement 10 holds only the statements of a sync that write an event or a scenario row to waiting for the migration
  or failing. F12: the decision on the bounds says that the some 78,000 sums assume one cache model for each scenario in
  a combination, which was not counted. The spec has 3,328 words, against 3,293. The status stays `draft`
- 2026-12-26T14:57:46Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `b84c1f2618aa85e5603ddf4eec5124877b91b360` as a delta from `61d46133895445afd5eba6f4363a6e6502865ef7`. Returned no
  findings. The review is in
  `.reviews/0029-faster-counterfactual-panels/spec-review-2026-12-26T145731Z-openai-gpt-6.3-astra.md`. Could not
  independently verify the live counts.
- 2026-12-26T14:58:33Z [human] approved the spec. The status is `approved`
- 2026-12-26T15:11:29Z [Claude Code, anthropic/claude-opus-5-6] as the planner, wrote `plan.md`. The sums are a table
  `usage_scenario_hour`, kept by triggers that add and subtract what a statement changed, and filled by migration 008.
  Tried in a throwaway Postgres 17.12 on made-up data above the size of the server's: the three panels returned equal
  rows in 0.04 seconds and less, and a new scenario for 169,638 events took 5.3 seconds against 3.6 without the sums,
  its slowest batch 35 ms. Two kinds of statement by hand cannot be kept right and are refused with an error, so that
  nothing of them is stored: a single statement that changes or deletes events and also writes scenario rows, and a
  write in a transaction above `READ COMMITTED`. No copy of the server's database is in the sandbox, so requirements 1,
  2, 3, 8 and 10 were not checked on one. The status stays `approved`
- 2026-12-26T15:12:55Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-26T15:14:18Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, added a task and a commit point to
  `plan.md`: `waits` and `form` move from `stored-attribution.test.js` to `postgres.js`, a refactoring in a commit of
  its own, since a second test file needs them
- 2026-12-26T15:20:20Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, ran `check-copy.mjs` in a
  throwaway Postgres 17 with 256 MB of `shared_buffers` and 16 MB of `work_mem`, on made-up data of 170,000 events,
  3,060,000 scenario rows and 258,864 sums, on a machine faster than the server: it stands in for no requirement on a
  copy. Before against `origin/master`, after against the tree of `eb9593e`. The rows of the five selections of
  requirement 3 were equal, also after a second run of migration 008. Over 30 days panel 40 took 0.47 s before and 0.07
  s after, panel 41 0.23 s and 0.02 s, panel 42 0.55 s and 0.03 s. A new scenario for every event took 3.0 s before,
  slowest batch 13 ms, and 3.8 s after, slowest 19 ms. Migration 008 took 5.3 to 5.7 s. Started during such a scenario
  sync it left the sums equal to the join, and the slowest batch waited 5.6 s. An upsert of 500 events took 11 ms
  unchanged and 54 ms with a changed cost, not compared with the form before
- 2026-12-26T15:21:08Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, built the plan. At `af72c4b`, the
  commit of the failing tests, `npm test` in `agent/` reported 812 tests, 797 passing and 15 failing, all tests of new
  behavior, and the comparisons of the panels with their old queries passed. On the tree of the README's last wrap,
  `npm test` reported 817 passing and none failing, and `npm run check-changes` passed. No copy of the server's database
  is in the sandbox, so requirements 1, 2, 3, 8 and 10 are not checked on one: that task of `plan.md` stays open and is
  the human's. Restoring a dump made after migration 008 was not tried, for want of `pg_dump`. A `WITH` whose event
  insert has `ON CONFLICT DO UPDATE` and which writes scenario rows is refused too, also where nothing conflicts, since
  Postgres fires the update triggers for it. The agent sends no such statement. Nothing was applied to the server or the
  live installation. The status stays `in-progress`
- 2026-12-26T15:26:26Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `e9d6ef7acc92b7cf965442dac0044495654205b8` for merging as a full review. Returned `S1`, `S2`, `S3`, `S4`, `P1` and
  `C1`. The findings are in
  `.reviews/0029-faster-counterfactual-panels/review-2026-12-26T152612Z-openai-gpt-6.2-sol.md`. Did not verify the
  checks on the server copy or a restore from a dump made after migration 008.
- 2026-12-26T15:26:55Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `e9d6ef7acc92b7cf965442dac0044495654205b8` for merging as a full review. Returned `S1`, `S2`, `S3`, `S4`, `P1`, `P2`,
  `C1`, `C2`, `C3`, `C4` and `C5` in
  `.reviews/0029-faster-counterfactual-panels/review-2026-12-26T152550Z-openai-gpt-6.3-astra.md`. All 817 tests passed,
  and the 15 failures at `af72c4b` reproduced. Could not verify the real-copy results and times, the original synthetic
  timings, dump restoration or Grafana on the server.
- 2026-12-26T15:27:53Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `e9d6ef7` into one. Returned `S1`, `S2`, `S3`, `S4`, `S5`, `S6`, `S7`, `P1`, `P2`, `P3`, `C1`, `C2`, `C3` and `C4`.
  Blocking findings: `S1`, `S2`, `S3`, `S4`, `S5`, `S6`, `S7`, `C1`, `C3`. The merged review is
  `.reviews/0029-faster-counterfactual-panels/merged-2026-12-26T152752Z-anthropic-claude-sonnet-5-6.md`, of the source
  reviews `review-2026-12-26T152612Z-openai-gpt-6.2-sol.md` and `review-2026-12-26T152550Z-openai-gpt-6.3-astra.md`.
  None was left out
- 2026-12-26T15:41:29Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `S1`, `S2`, `S3`, `S5`,
  `S7`, `P1`, `P2`, `P3`, `C1`, `C2`, `C3` and `C4` of the merged review of `e9d6ef7`, as accepted by the definition of
  the orchestrator. `S7` stays open: the checks on a copy of the server's database are the human's, since the sandbox
  holds no copy. Added tasks to `plan.md`. `S2` changes what the plan said of the unique index, which becomes an index
  that is not unique
- 2026-12-26T15:41:29Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, proposed to decline `S4`: no
  requirement is made false, since a refused statement commits nothing and the sums stay equal to the join. Only
  statements entered by hand are refused, and each has a remedy that the error and the README name: two statements in
  one transaction, at the default isolation. Keeping them would add work to every write of the agent, a row that each
  writer updates for the isolation levels and a way to work the sums out anew for a combined statement. The consequence
  of declining is a limit that the spec does not name, which the human may want the specifier to add
- 2026-12-26T15:41:30Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, proposed to decline `S6`: no
  writer of the tool can store `NaN`, since the agent turns a cost that is not finite into 0 for an event and computes
  scenario costs from finite rates and token counts, so only a statement entered by hand can. The affected sum then
  shows `NaN`, not a wrong figure, and applying migration 008 again after the correction repairs it. Keeping such a
  value right needs more columns or a recomputation on the path of every write
- 2026-12-26T15:44:40Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `S1`, `S2`,
  `S3`, `S5` and `C2`: at `5cc5db6`, without the fixes, `npm test` in `agent/` reported 822 tests and 5 failing, those
  of these findings: the dense cut hour in `dashboards.test.js`, the long project and the replaced event in
  `scenario-sums.test.js`, and selection 3 and the taken name in `check-copy-sums.test.js`. With the fixes, at
  `3985892`, all 822 passed
- 2026-12-26T15:44:40Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `P2`: at
  `3985892`, with `cost_usd` taken out of the columns that `usage_scenario_hour_of_events` compares, uncommitted, the
  corrected test of the upserted event failed, and the test as it was at `e9d6ef7` passed
- 2026-12-26T15:44:40Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `P3`: at
  `3985892`, with the two cut predicates of panel 40 made unusable for an index, uncommitted, the corrected test counted
  2580 rows of `usage_event` where 6 were expected, and failed
- 2026-12-26T15:44:41Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C1`: none, no
  test checks the length of a line
- 2026-12-26T15:44:41Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C3`: none, the
  depth of nesting changes nothing a test can see
- 2026-12-26T15:44:41Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, ran `check-copy.mjs` again on
  made-up data as before, with the tree of `3985892`. The rows of the five selections of requirement 3 were equal. Over
  30 days panel 40 took 0.48 s before and 0.05 s after, panel 41 0.23 s and 0.02 s, panel 42 0.56 s and 0.03 s. A new
  scenario for every event took 3.1 s before, slowest batch 13 ms, and 3.9 s after, slowest 19 ms. Migration 008 took
  5.4 s, and started during such a scenario sync it left the sums equal to the join, with the slowest batch at 5.3 s. An
  upsert of 500 events with 18 scenarios each, timed apart on 170,000 events before and after migration 008, took some
  10 ms both times when unchanged, and 10 ms before and 52 ms after with a changed cost
- 2026-12-26T15:44:41Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, fixed the accepted findings but
  `S7`. `npm test` in `agent/` reported 822 passing and none failing on `3985892`. `S7` stays open for the human's check
  on a copy, and `S4` and `S6` wait for the human's decision. Nothing was applied to the server or the live
  installation. The status stays `in-progress`
- 2026-12-26T18:23:10Z [human] decided the proposed decline of `S4`: declined
- 2026-12-26T18:23:10Z [human] decided the proposed decline of `S6`: declined
- 2026-12-26T18:23:21Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, added two limitations to the
  decisions of the spec, as the human decided when declining `S4` and `S6`: a write by hand above read committed, and
  one statement that changes or deletes events and also writes scenario rows, are refused with an error that names the
  remedy, and requirements 5 and 6 do not promise that they are accepted; and a cost is a finite number, so that
  requirement 5 does not cover a `NaN` entered by hand, which applying the migration again repairs. No requirement
  changes. The spec has 3,567 words, against 3,328
- 2026-12-26T18:32:48Z [Claude Code, anthropic/claude-fable-5-2] at the request of the human, ran `check-copy.mjs` for
  `S7` on the server, rpi5: a throwaway container of Postgres 17 beside the live one, with 256 MB and 16 MB, a memory
  limit of 1.5 GB and Docker's 64 MB of `/dev/shm`, with the server's dump of 2026-12-26T14:25Z, 162,420 events and
  2,893,836 scenario rows. The dump held no migration 007, so that of `master` was applied to the copy first. The script
  ran on the desktop client through an SSH tunnel, with `master` at `ab38d54` for the run before and the branch at
  `7d5e2fd` for the run after, so the work of Postgres was the server's. The times are of a second run, in seconds,
  before and after migration 008. Over the 30 days: panel 40 actual 0.07 and 0.08, panel 40 scenarios 3.20 and 0.08,
  panel 41 0.13 and 0.02, panel 42 2.14 and 0.09. Over the 24 hours: panel 40 scenarios 0.23 and 0.01, panel 42 2.14 and
  0.09. In all five selections of requirement 3, the one with a change of the clock included, no query took more than
  0.11 after, so requirement 1 holds. After, panels 41 and 42 read no row of `usage_event` or `usage_scenario`, and the
  scenario query of panel 40 only those of the cut hours, 69 events and 1,242 scenario rows over the 30 days against
  162,420 and 1,991,592 before, so requirement 2 holds. `diff -r` found the 20 results equal before and after, and again
  after a second application of migration 008, so requirement 3 holds. A new scenario for every event took 21.1 s
  before, slowest batch 0.51 s, and 24.6 s after, slowest 0.33 s, after which the sums equalled the join, so requirement
  8 holds. Migration 008 left 76,305 sums. Its first application was not timed, by a slip in the command, and its second
  took 38.6 s. Applied a third time 4 seconds into such a scenario sync, it took 43.3 s, and the batch that waited for
  it was cancelled at the statement timeout of 30 seconds, so that sync failed, which requirement 10 allows. After both,
  the sums differed from the join in 0 rows. So on the server a sync that meets the migration can fail once, and ships
  at the device's next run. Ticked the task of the check against a copy in `plan.md`. The copy was removed, and the live
  installation was not touched
- 2026-12-26T21:40:30Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, took up the step again after the
  human's resume. `S4` and `S6` are decided `declined` and are not proposed again, and the run on the server recorded
  above holds the checks and times that `S7` asked for, so no finding of the merged review of `e9d6ef7` is left to
  apply. Since `a7dac53` only the unit's `spec.md`, `plan.md` and `record.md` changed. After `npm ci` in `agent/`,
  `npm test` there reported 822 passing and none failing on `9962459`, and `npm run check-changes` passed. The status
  stays `in-progress`
- 2026-12-26T21:43:23Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `b4bcb58bd2e97dabc625b2f15355712689c9d926` for merging as a delta review from
  `e9d6ef7acc92b7cf965442dac0044495654205b8`. Returned `S8` and `C5` in
  `.reviews/0029-faster-counterfactual-panels/review-2026-12-26T214251Z-openai-gpt-6.3-astra.md`. All 822 tests passed
  and the five failures at `5cc5db6` reproduced. Could not independently repeat the server-copy measurements or the
  original synthetic benchmark.
- 2026-12-26T21:43:54Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `b4bcb58bd2e97dabc625b2f15355712689c9d926` for merging as a delta review from
  `e9d6ef7acc92b7cf965442dac0044495654205b8`. Returned `P1` and `P4`. The findings are in
  `.reviews/0029-faster-counterfactual-panels/review-2026-12-26T214327Z-openai-gpt-6.2-sol.md`. All 822 tests and the
  change check passed. Did not independently rerun the documented server-copy checks or verify a restore from a dump
  made after migration 008.
- 2026-12-26T21:44:20Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `b4bcb58` into one. Returned `S8`, `P1`, `P4` and `C5`. Blocking findings: `C5`. The merged review is
  `.reviews/0029-faster-counterfactual-panels/merged-2026-12-26T214420Z-anthropic-claude-sonnet-5-6.md`, of the source
  reviews `review-2026-12-26T214251Z-openai-gpt-6.3-astra.md` and `review-2026-12-26T214327Z-openai-gpt-6.2-sol.md`.
  None was left out
- 2026-12-26T21:45:19Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `S8`, `P1`, `P4` and `C5`
  of the merged review of `b4bcb58`, as accepted by the definition of the orchestrator. `S8` stays open: the sentence is
  in `spec.md`, which the implementer does not change. It says that a write of an event above read committed is refused,
  while only a change or deletion of an event is, as the README says, and a plain insert is stored. The correction is
  the specifier's
- 2026-12-26T21:45:19Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C5`: at
  `e2afaf8`, without the fix, the test of the count in `check-copy-sums.test.js` failed, since `check-copy-query.mjs`
  had no `rowsRead`
- 2026-12-26T21:45:19Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, fixed `C5`, `P1` and `P4`.
  `npm test` in `agent/` reported 823 passing and none failing on the tree of
  `feature-0029 Count the rows of a plan in one place`. `check-copy.mjs` was changed only in where it counts the rows of
  a plan, after the run on the server, and its test runs both its modes. The changes to `agent/test/` come after the
  last review of the run, so the unit needs another review before it can be `implemented`. The status stays
  `in-progress`
- 2026-12-26T21:46:17Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at
  `4b91bf3a30e9e471b0974cd559e930d68e7bbda1` for merging as a delta review from
  `b4bcb58bd2e97dabc625b2f15355712689c9d926`. Returned `S8` in
  `.reviews/0029-faster-counterfactual-panels/review-2026-12-26T214556Z-openai-gpt-6.3-astra.md`. All 823 tests passed
  and the regression failure at `e2afaf8` reproduced. Did not repeat the server-copy measurements.
- 2026-12-26T21:46:24Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `4b91bf3a30e9e471b0974cd559e930d68e7bbda1` for merging as a delta review from
  `b4bcb58bd2e97dabc625b2f15355712689c9d926`. Returned `S8`. The findings are in
  `.reviews/0029-faster-counterfactual-panels/review-2026-12-26T214618Z-openai-gpt-6.2-sol.md`. All 823 tests and the
  change check passed. Did not independently repeat the server-copy measurements or verify a restore from a dump made
  after migration 008.
- 2026-12-26T21:46:43Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `4b91bf3` into one. Returned `S8`. Blocking findings: none. The merged review is
  `.reviews/0029-faster-counterfactual-panels/merged-2026-12-26T214643Z-anthropic-claude-sonnet-5-6.md`, of the source
  reviews `review-2026-12-26T214556Z-openai-gpt-6.3-astra.md` and `review-2026-12-26T214618Z-openai-gpt-6.2-sol.md`.
  None was left out
- 2026-12-26T21:55:29Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the limitation on
  statements by hand in the spec for `S8` of the merged review of `4b91bf3`, an error of the specifier's own wording:
  above read committed, a change or deletion of an event and a write of a scenario row are refused, and a plain insert
  of an event is stored, as the migration and the README have it. No requirement changes, and nothing outside the unit's
  directory
- 2026-12-26T21:56:23Z [human] set the unit to implemented, on the review at `4b91bf3`. The status is `implemented`

## Amendments

- 2026-12-26T22:15:59Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer of unit 0031, added a note on the
  check of this unit: the `panels` mode of `check-copy.mjs` reads the dashboard of a checkout from before unit 0031,
  which moved panels 40 to 42 to `harness-counterfactuals`, and the tests that ran that mode against the tree went with
  the move. The script is unchanged
