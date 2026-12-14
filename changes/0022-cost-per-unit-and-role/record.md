---
kind: feature
status: implemented
timestamp: 2026-12-13T22:04:45Z
---

# 0022 Tokens and cost per unit and role

## Log

- 2026-12-13T22:04:57Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on `master`, wrote `spec.md` at the
  human's request, after sparring on how a session can be tied to its unit and after the kit's units 0165 and 0171.
  Checked the first real traces against the stored usage, read-only: lines of all five harnesses matched by session id.
  Decided by the human: a session with several labels is divided by time, no backfill of units from before the trace,
  the list price by default with a selector of the scenarios, a sandbox's trace labels usage of its own home alone, and
  lines without a role and lines of another project give no label. The specifier's choices, which the human has not
  decided: a dashboard of its own with whole units, no feature flag, `doctor` failing on an unknown version and not on a
  damaged line, the count of events without a scenario's price, and labels kept in the archive. The human has not
  decided BTR1 to BTR3. The spec holds 2494 words. The status is `draft`
- 2026-12-13T23:59:08Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on `master`, added a selector of the
  role to the dashboard, at the human's request, in requirements 8 to 11 and a decision. The specifier's choices, which
  the human has not decided: it takes one or more roles with all as its default, it narrows the list of units and the
  selected unit alike, and it leaves the unattributed remainder as it is. The human has not decided BTR1 to BTR3. The
  spec holds 2594 words. The status is `draft`
- 2026-12-14T00:05:03Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on `master`, revised the spec after
  the human's decisions: BTR2 is taken and is now R18, BTR1 and BTR3 are left out, and what the unit adds to the agent
  is behind a feature flag, which the human also made a rule for everything that requires AgentRite, now in `AGENTS.md`.
  The flag is R17. The specifier's choices, which the human has not decided: the flag is named `units`, the example
  configuration holds it as `false`, the dashboard and the schema check are not behind it, and the command takes only a
  time and prints the document the spec describes. The spec holds 3122 words. The status is `draft`
- 2026-12-14T00:08:38Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed spec.md and record.md in full at
  b0fb98f9416de3a62047f1eaa338f117b8a8f2c2. Findings F1 to F9 are in
  .reviews/0022-cost-per-unit-and-role/spec-review-2026-12-14T000802Z-openai-gpt-6.2-sol.md. Could not independently
  check the desktop and sandbox trace sample or the live usage and cost figures cited in the spec.
- 2026-12-14T00:16:00Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on `master`, revised the spec after
  the human's decisions on the spec review of b0fb98f, whose findings F1 to F9 are all accepted. F1: the home of an
  event is recorded with it whatever the flag says and survives a restore, and an event without a known home is
  unattributed. F2: a label holds its device and home. F3: each variant is a row of its own and the shared work is in
  the row without a variant. F4: projects with the same last segment are shown as one, a limitation. F5: every stored
  scenario is shown for every unit and entry, with no price where it has none. F6 to F8: corrected statements on the
  empty dashboard, on when the kit writes a line and on why a damaged line does not fail `doctor`. F9: the counts of
  `doctor` include the lines requirement 14 refuses. Added a limitation the review did not name: a session that logs
  only from a temporary copy of the project is unattributed. The human also decided that `doctor` fails until `units` is
  set, as for every flag. The spec holds 3582 words. The status is `draft`
- 2026-12-14T00:19:01Z [OpenCode, openai/gpt-6.2-sol] as the spec-reviewer, Reviewed spec.md and record.md as a delta
  from b0fb98f9416de3a62047f1eaa338f117b8a8f2c2 at e6bb05d789b54c280d0883dcabfc235f36e59778. Finding F10 is in
  .reviews/0022-cost-per-unit-and-role/spec-review-2026-12-14T001842Z-openai-gpt-6.2-sol.md. Could not independently
  check the live trace sample and cost figures cited in the spec.
- 2026-12-14T00:19:45Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, on `master`, settled F10 of the delta
  spec review of e6bb05d, accepted by the human: the limitation on a session that logs only from a temporary copy holds
  in the user's own home alone, since the project a line of an extra home names is not used. The limitation on a session
  that works on one project from another's directory had the same fault and is corrected too. No requirement changed.
  The spec holds 3615 words. The status is `draft`
- 2026-12-14T00:20:10Z [human] approved the spec. The status is `approved`
- 2026-12-14T11:03:25Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against the tree at
  `a85de02`. Attribution is a Postgres view over the events and the labels, which the unit tests run in SQLite, and the
  dashboard and the command share it. The events of before this unit get their home in a pass that changes no other
  field, and not by a backfill, since requirement 7 allows no change of tokens or prices. The two views and drafts of
  the panels' queries ran on synthetic rows in an in-memory Postgres. Grafana and real data were not at hand, so the
  plan names what falls to the human where the implementer has neither. The status stays `approved`
- 2026-12-14T11:03:46Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-14T11:12:50Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, changed an existing test the plan
  does not name, `a backfill updates the events stored before under their keys` in `antigravity.test.js`: its stored
  events now hold a home, since a re-read of an event without one adds it and counts as a change (requirement 5)
- 2026-12-14T11:16:10Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the plan. On `09a2a58`,
  `npm test` in `agent/` passes 718 tests, also with `HOME` set to an empty directory, and `npm run check-changes`
  passes. The tests of `8edc117` were seen to fail before the code: 34 of 672, all of them new or changed there
- 2026-12-14T11:16:10Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, checked `14d090f` against
  `pglite`, installed outside the repository, as Docker is not available. Migration 006 applied twice to the default
  branch's schema, and the views, columns and indexes then equal those of a fresh install. After a sync of synthetic
  usage with two projects, a variant, two roles in one session, an extra home and a partly priced scenario, the SQL of
  each variable and panel, with macros and variables replaced by hand, ran with the list price and the scenario, for all
  roles and one, and without any label. Panels 2 and 3 added up to the unit's row, `harness-usage units` gave the
  figures of panel 1, and the extra home's line naming a session of the user labelled nothing. `unitsSince` over 100,000
  events, 5,000 labels and 16 scenarios took 9.0 s
- 2026-12-14T11:16:11Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, did not run the dashboard in
  Grafana, which is not available in the sandbox: that check is the human's
- 2026-12-14T11:16:11Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, had no copy of the installation's
  data or database, so the plan's check against real data, with the comparison of the kit's unit 0171, is the human's.
  Ran a smaller one on `14d090f` with a copy of the sandbox's own Claude Code transcripts and trace: of 1,039 events
  stored by the default branch's agent, a sync with `units` enabled gave all a home and changed no other field, the
  view's sums of events, tokens and cost equal those of the events (the cost is 0, the test price table having no rate
  for these models), and `unit traces` passed with 3 labels, all matching stored usage
- 2026-12-14T11:20:52Z [Junie CLI, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `8c703d6` for merging as a
  full review. Returned `S1` to `S5`, `P1`, `C1` and `C2`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T112024Z-openai-gpt-6.2-sol.md`. The agent suite, change check
  and synthetic Postgres checks passed. Did not verify provisioned Grafana or the comparison against a copy of the
  installation data.
- 2026-12-14T11:21:54Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `8c703d6` for merging as a
  full review. Returned `S1` to `S6`, `P1`, `P2` and `C1` to `C4`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T112053Z-openai-gpt-6.3-astra.md`. Did not verify Grafana, the
  installation data and unit 0171, or the exact historical sample and benchmark fixture.
- 2026-12-14T11:22:08Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `8c703d6` for merging as a
  full review. Returned `S1`, `S2`, `S3`, `S4`, `P1`, `C1` and `C2`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T112128Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the reconciliation against a copy of the installation data.
- 2026-12-14T11:22:52Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `8c703d6` for merging as a full
  review. Returned `S1`, `S2`, `S3`, `S4`, `P1`, `C1` and `C2`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T112237Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the check against a copy of the maintainer’s real data.
- 2026-12-14T11:24:38Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `8c703d6` into one. Returned `S1` to `S11`, `P1`, `P2` and `C1` to `C4`. Blocking findings: `S1`, `S2`, `S3`, `S4`,
  `S5`, `S6`, `S7`, `S8`, `S9`, `S10`, `S11`, `C1`, `C2`, `C3`. The merged review is
  `.reviews/0022-cost-per-unit-and-role/merged-2026-12-14T112438Z-anthropic-claude-sonnet-5-5.md`, of the source reviews
  `review-2026-12-14T112024Z-openai-gpt-6.2-sol.md`, `review-2026-12-14T112053Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-14T112128Z-openai-gpt-6.2-sol.md` and `review-2026-12-14T112237Z-openai-gpt-6.2-sol.md`. No source
  review was left out
- 2026-12-14T11:31:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S1` to `S11`, `P1`, `P2`
  and `C1` to `C4` of the review of `8c703d6` by the definition of the orchestrator, not as a decision of the human, and
  proposed no decline
- 2026-12-14T11:31:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed them in `e9c37bb`. The
  regression tests are `aac0b6a`, on which `npm test` in `agent/` failed 15 of 735 before the fixes, for `S1`, `S2`,
  `S4`, `S6` to `S11`, `P1`, `P2` and the home of a pass that fails; its end-to-end test also failed there, on a wrong
  expectation of its own that `da6b79a` corrects. `da6b79a` corrects the test of `S3`, which passed
  there since the archive still held lines with a home: run with that test on the code of `c77ecf9`, it failed, as did
  four others of `event-homes.test.js`, and the end-to-end test passed, being coverage that was missing (`C2`), as are
  the tests of the sink (`C3`). The test of `C4` is the existing one of `doctor`'s counts: on `c77ecf9` with `TMPDIR` a
  symlink it failed 1 of 98
- 2026-12-14T11:31:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, settled the findings so. `S1`: the
  home of a shipped event is sent alone and set only where the row has none. `S2`: every line taken is kept and
  archived, in a table of its own. `S3`: the line with the home is appended whatever hash the archive holds. `S4` and
  `P1`: a transaction per trace, and only the reading is caught. `S5`: the README says what the flag covers. `S6`: the
  pass is answered with a stored event no remainder equals. `S7` and `S11`: the trace is opened, and a link to nothing
  throws. `S8`: `doctor` counts distinct labels. `S9`: the unit is one directory name and the fields are in the
  contract's order. `S10`: ingest never gives a stored event a home, only the pass does; where only a copy in an extra
  home still holds the session, the event gets that home. `P2`: no limit on the labels handed out. `C1`: the em dashes
  and long lines are gone, but for SQL and description strings of the dashboard, which the human's decision of
  2026-12-11 in unit 0012 lets exceed the limit. `C4`: the scratch directory is a real path. This takes back the change
  to `antigravity.test.js` logged above, which `S10` makes needless
- 2026-12-14T11:31:13Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, brought `plan.md` in line with
  these fixes: the rule of ingest, the recording of a home, the keys of labels, the form of a line, the counts of
  `doctor` and the files. On `e9c37bb`, `npm test` passes 735 tests, also with an empty `HOME` and a linked `TMPDIR`. In
  `pglite`, the home-only update set homes only on rows without one and left their cost, and the earlier end-to-end
  script ran through. Grafana and the installation's data were not at hand, as before
- 2026-12-14T11:34:15Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `761e1ec` for merging as a
  delta review from `8c703d6`. Returned `S1`, `S12` and `P3`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T113335Z-openai-gpt-6.3-astra.md`. Did not verify Grafana or
  the comparison against a copy of the installation data, including unit 0171.
- 2026-12-14T11:34:42Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `761e1ec` for merging as a
  delta review from `8c703d6`. Returned `S1`, `S10` and `S12`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T113404Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the reconciliation against a copy of the installation data.
- 2026-12-14T11:34:44Z [Junie CLI, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `761e1ec` for merging as a
  delta review from `8c703d6`. Verified the corrections of the round 1 findings as originally reported. Returned `S12`
  and `S13`. The findings are in `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T113410Z-openai-gpt-6.2-sol.md`.
  The agent suite and the change check passed. Did not verify provisioned Grafana or the comparison against a copy of
  the installation data.
- 2026-12-14T11:36:03Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `761e1ec` for merging as a
  delta review from `8c703d6`. Returned `S1`, `S2` and `S10`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T113557Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the check against a copy of the installation data.
- 2026-12-14T11:36:45Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `761e1ec` into one. Returned `S1`, `S2`, `S10`, `S12`, `S13` and `P3`. Blocking findings: `S1`, `S2`, `S10`, `S12`,
  `S13`. The merged review is
  `.reviews/0022-cost-per-unit-and-role/merged-2026-12-14T113645Z-anthropic-claude-sonnet-5-5.md`, of the source reviews
  `review-2026-12-14T113335Z-openai-gpt-6.3-astra.md`, `review-2026-12-14T113404Z-openai-gpt-6.2-sol.md`,
  `review-2026-12-14T113410Z-openai-gpt-6.2-sol.md` and `review-2026-12-14T113557Z-openai-gpt-6.2-sol.md`. No source
  review was left out
- 2026-12-14T11:39:15Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S1`, `S2`, `S12`, `S13`
  and `P3` of the review of `761e1ec` by the definition of the orchestrator, not as a decision of the human, and
  proposes to decline `S10`
- 2026-12-14T11:39:15Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed them in `4daffcb`. `S1`: an
  event without a home is held in the outbox without the field, so that one read again before the pass is no change.
  `S2`: restore inserts no label for a line taken already. `S12`: the home-only update matches the device too. `S13`:
  the line the pass appends is the archived one with the home. `P3`: `plan.md` has tasks for the added tests, and is
  brought in line with the other fixes, as is `README.md`. The regression tests are `fce91f6`, on which `npm test` in
  `agent/` failed 7 of 739, each for `S1`, `S2`, `S12`, `S13` or the changed way a home is recorded. On `4daffcb` it
  passes 739. In `pglite` the home-only update set homes only on rows without one, and the earlier end-to-end script ran
  through
- 2026-12-14T11:39:15Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `S10`: nothing
  the store holds tells which home an event stored before this unit was read from. A match of harness, session and
  message is all there is, also for the events of a sandbox home, which requirement 5 has get their home as far as the
  harness still holds the session. Giving extra homes no home in the pass would leave all older sandbox usage
  unattributed, and narrowing by the stored project changes nothing, since a label applies only within one project. The
  case needs the user's own transcript gone, a listed copy of it filed under the same project and a trace in that copy
  that names the session. The pass reads the user's own home first, ingest gives a stored event no home, and `README.md`
  states what is left
- 2026-12-14T11:42:26Z [human] decided the proposed decline of `S10`: declined
- 2026-12-14T11:42:28Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, on the human's decision, added to
  the accepted limitations of `spec.md`, and to the limits in `README.md`, that an event stored before this unit, whose
  session is left only as a copy in an extra home, gets that home, in `a50a2bf`. No code changed, and `S10` needs none
- 2026-12-14T11:45:23Z [Junie CLI, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `1cf3e14` for merging as a
  delta review from `761e1ec`. Returned `S12`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114459Z-openai-gpt-6.2-sol.md`. The agent suite and change
  check passed. Did not verify provisioned Grafana or reconciliation against a copy of the installation data.
- 2026-12-14T11:45:45Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `1cf3e14` for merging as a
  delta review from `761e1ec`. Returned `S12`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114539Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the check against a copy of the installation data.
- 2026-12-14T11:45:50Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `1cf3e14` for merging as a
  delta review from `761e1ec`. Returned `S14` and `C5`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114515Z-openai-gpt-6.3-astra.md`. Did not verify provisioned
  Grafana or the comparison against a copy of the installation data, including unit 0171.
- 2026-12-14T11:45:56Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `1cf3e14` for merging as a
  delta review from `761e1ec`. Returned `S12`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114529Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the reconciliation against a copy of the installation data.
- 2026-12-14T11:46:21Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `1cf3e14` into one. Returned `S12` and `C5`. Blocking findings: `S12`, `C5`. The merged review is
  `.reviews/0022-cost-per-unit-and-role/merged-2026-12-14T114621Z-anthropic-claude-sonnet-5-5.md`, of the source reviews
  `review-2026-12-14T114459Z-openai-gpt-6.2-sol.md`, `review-2026-12-14T114515Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-14T114529Z-openai-gpt-6.2-sol.md` and `review-2026-12-14T114539Z-openai-gpt-6.2-sol.md`. No source
  review was left out
- 2026-12-14T11:47:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S12` and `C5` of the
  review of `1cf3e14` by the definition of the orchestrator, not as a decision of the human, and proposed no decline
- 2026-12-14T11:47:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `C5` in `6270106`, a change
  of the tests alone, after which `npm test` in `agent/` passed 739: one function sets up what the sink is sent, and one
  adapter in `helpers.js` serves the recording test and the preload. Fixed `S12` in `4e5a361`: a queued home takes its
  device from the stored payload, so that a store whose column is stale is covered too, and `plan.md` says so. Its test
  is `b5de0e5`, on which the suite failed that one test of 740. On `4e5a361` it passes 740. The sink's statements did
  not change
- 2026-12-14T11:47:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, saw
  `fromCatalogCost: a converted cost prices an event exactly like the flat one, tier included` of `pricing.test.js`,
  which this unit does not touch, fail once in a run of the suite and pass in the next ones. It compares two valuations
  that each hold the time they were made, so it can fail where they fall in two milliseconds. Left as it is
- 2026-12-14T11:48:51Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `09f6f4b` for merging as a
  delta review from `1cf3e14`. Returned no findings. The review is in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114829Z-openai-gpt-6.3-astra.md`. Did not verify provisioned
  Grafana or the comparison against a copy of the installation data, including unit 0171.
- 2026-12-14T11:49:04Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `09f6f4b` for merging as a
  delta review from `1cf3e14`. Returned no findings. The findings file is
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114846Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the reconciliation against a copy of the installation data.
- 2026-12-14T11:49:08Z [Junie CLI, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `09f6f4b` for merging as a
  delta review from `1cf3e14`. Returned `P4`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114850Z-openai-gpt-6.2-sol.md`. All 740 agent tests and the
  change check passed. Did not verify provisioned Grafana or reconciliation against a copy of the installation data.
- 2026-12-14T11:49:23Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `09f6f4b` for merging as a
  delta review from `1cf3e14`. Returned `C5`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T114918Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the check against a copy of the installation data.
- 2026-12-14T11:49:49Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `09f6f4b` into one. Returned `C5` and `P4`. Blocking findings: `C5`. The merged review is
  `.reviews/0022-cost-per-unit-and-role/merged-2026-12-14T114949Z-anthropic-claude-sonnet-5-5.md`, of the source reviews
  `review-2026-12-14T114829Z-openai-gpt-6.3-astra.md`, `review-2026-12-14T114846Z-openai-gpt-6.2-sol.md`,
  `review-2026-12-14T114850Z-openai-gpt-6.2-sol.md` and `review-2026-12-14T114918Z-openai-gpt-6.2-sol.md`. No source
  review was left out
- 2026-12-14T11:50:16Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `P4` and `C5` of the
  review of `09f6f4b` by the definition of the orchestrator, not as a decision of the human, and proposed no decline
- 2026-12-14T11:50:16Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed them in `cc96c2a`: the test
  of the query of `unitsSince` takes the shared adapter of `helpers.js`, and the tasks of `plan.md` name the test of a
  former device name. No code of the agent changed. On `cc96c2a` `npm test` in `agent/` passes 740
- 2026-12-14T11:51:11Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `e8bb135` for merging as a
  delta review from `09f6f4b`. Returned no findings. The findings file is
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T115055Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the reconciliation against a copy of the installation data.
- 2026-12-14T11:51:18Z [Junie CLI, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `e8bb135` for merging as a
  delta review from `09f6f4b`. Returned no findings. The review is in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T115056Z-openai-gpt-6.2-sol.md`. All 740 agent tests and the
  change check passed. Did not verify provisioned Grafana or reconciliation against a copy of the installation data,
  including unit 0171.
- 2026-12-14T11:51:19Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `e8bb135` for merging as a
  delta review from `09f6f4b`. Returned no findings. The review is in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T115101Z-openai-gpt-6.3-astra.md`. Did not verify provisioned
  Grafana or the comparison against a copy of the installation data, including unit 0171.
- 2026-12-14T11:51:44Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `e8bb135` for merging as a
  delta review from `09f6f4b`. Returned no findings. The review is in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T115139Z-openai-gpt-6.2-sol.md`. Did not verify Grafana
  rendering or the check against a copy of the installation data.
- 2026-12-14T11:52:09Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `e8bb135` into one. Returned no findings. Blocking findings: none. The merged review is
  `.reviews/0022-cost-per-unit-and-role/merged-2026-12-14T115209Z-anthropic-claude-sonnet-5-5.md`, of the source reviews
  `review-2026-12-14T115055Z-openai-gpt-6.2-sol.md`, `review-2026-12-14T115056Z-openai-gpt-6.2-sol.md`,
  `review-2026-12-14T115101Z-openai-gpt-6.3-astra.md` and `review-2026-12-14T115139Z-openai-gpt-6.2-sol.md`. No source
  review was left out
- 2026-12-14T12:06:04Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, on the host, made the check against
  real data that the sandbox could not, on `d857570`: a copy of the desktop client's data directory and a Postgres
  restored from the backup of 2026-12-14, synced once with the code of `master`, migrated twice with 006 and synced with
  `units` as `true`. Of the 92,282 events in Postgres and the 88,029 in the local store none changed but in `home`, and
  no scenario cost changed. 80,371 got a home. Units and remainder add up to all events, tokens and cost. `unit traces`
  and `postgres schema` pass. `harness-usage units` gives $14.35 for the unit 0171 of the kit, as the spec does. The
  live installation was not touched
- 2026-12-14T12:06:05Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, made the check in Grafana 11.4.0, on
  that Postgres and `d857570`, and found requirement 10 false: for every selected unit, panels 2 and 3 showed no data.
  `${unit:sqlstring}` puts a backslash before the double quotes of `unit_key`, which is JSON, so it equalled no row. The
  earlier checks had replaced the variables by hand
- 2026-12-14T12:06:05Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, fixed it in `a4f8db1`: the selector
  gives `md5(unit_key)` and both panels compare that. It also widens the columns of the unit and of the session id,
  which were cut off. The regression test is `ee82b3d`, on which it was the one test of 13 in `dashboards.test.js` that
  failed. `3593c1c` wraps a line of it, and there `npm test` passes 741. `plan.md` has the task and the reason
- 2026-12-14T12:06:05Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, repeated the check in Grafana on
  `a4f8db1`, with a new copy of the data: panels 2 and 3 show the usage of the selected unit, for all roles and for one,
  a scenario without prices for a role shows `no price` with the number of events, and without any label no panel shows
  an error and all usage is unattributed. The queries of `harness-runs` and `harness-usage` all succeeded. The throwaway
  containers and copies are removed
- 2026-12-14T12:15:04Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `ecb487f` as a delta review
  from `e8bb135`. Returned `C6`. Blocking findings: `C6`. The findings are in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T121442Z-openai-gpt-6.2-sol.md`. Did not independently verify
  Grafana rendering or the reconciliation against a copy of the installation data, including unit 0171.
- 2026-12-14T12:20:18Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, accepted `C6` of the review of
  `ecb487f` and fixed it in `17e0f4d`, a change of a test and of its tasks in `plan.md` alone: one test now holds the
  one comparison with the selected unit in panel 2 and both in panel 3, and the other test no longer looks at them. With
  the filter taken out of the subquery of panel 3, with the one on its usage taken out, and with the dashboard of
  `d857570`, that one test of 13 in `dashboards.test.js` failed each time. On `17e0f4d` `npm test` in `agent/` passes
  741
- 2026-12-14T12:23:55Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `eaa459d` as a delta review
  from `ecb487f`. Returned no findings. Blocking findings: none. The review is in
  `.reviews/0022-cost-per-unit-and-role/review-2026-12-14T122333Z-openai-gpt-6.2-sol.md`. Did not independently rerun
  Grafana or reconcile against a copy of the installation data, including unit 0171.
- 2026-12-14T12:25:20Z [human] set the unit to implemented, on the review at `eaa459d`. The status is `implemented`

## Amendments
