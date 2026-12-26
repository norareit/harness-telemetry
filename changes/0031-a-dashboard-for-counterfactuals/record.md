---
kind: feature
status: implemented
timestamp: 2026-12-26T22:06:24Z
supersedes:
---

# A dashboard for counterfactuals

## Log

- 2026-12-26T22:06:25Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who wants the four panels at the bottom of `harness-usage`, the three comparisons with scenarios and the
  applied rates, on a dashboard of their own, so that they cannot affect the usage dashboard. The kind is a feature,
  since the move needs decisions: the new dashboard does not refresh, the panels keep their numbers, and the tests that
  run the frozen check of unit 0029 against the dashboard of the tree go. The status is `draft`
- 2026-12-26T22:08:46Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, the human decided three things the
  spec already holds, so the spec stays as written: the new dashboard does not refresh on its own, the tests that run
  the `panels` mode of the check of unit 0029 against the tree are removed, and items 1 and 2 of "Beyond the request"
  are declined and stay as written. The spec has 1,024 words. The status stays `draft`
- 2026-12-26T22:10:28Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `decdb4b`. Returned `F1` and `F2`. The findings are in
  `.reviews/0031-a-dashboard-for-counterfactuals/spec-review-2026-12-26T221000Z-openai-gpt-6.3-astra.md`. Could not
  verify refresh, selector state or provisioning latency in a running Grafana.
- 2026-12-26T22:11:35Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, corrected the spec after the spec
  review at `decdb4b4`, at the request of the human, who asked for its findings to be processed. Both are minor and
  fixed. F1: the supported usage says what apart means, that one dashboard sends none of the queries of the other and
  shows none of its errors, and that both still read the same Postgres. F2: the context says that the panels show the
  cost stored for each scenario, a retired one whose rows are still stored included, and not that of the configured
  scenarios. No requirement changes. The spec has 1,088 words, against 1,024. The status stays `draft`
- 2026-12-26T22:12:27Z [human] approved the spec. The status is `approved`
- 2026-12-26T22:14:01Z [Claude Code, anthropic/claude-opus-5-6] as the planner, wrote `plan.md` against `63da414`. The
  panels move as text, two digests of `harness-usage.json` taken before the move hold that nothing else changes, and
  every requirement has a task. The suite passes on that tree, with 823 tests and none skipped. The status stays
  `approved`
- 2026-12-26T22:14:44Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-26T22:16:18Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, built the plan in `a0c24c5`,
  `404b43e` and `e659a4c`. At `a0c24c5`, without the move, 10 of 826 tests failed: the 4 of the new file, the 2 of what
  `harness-usage` holds and the 4 that run the queries of panels 40 to 42. At `e659a4c` `npm test` in `agent/` passes
  with 826 tests and none skipped, and `npm run check-changes` passes. The lines of the four panels differ from those at
  `404b43e~1` only in the four `gridPos` lines, and the diff of `harness-usage.json` adds no line but the closing brace
  of panel 30. Did not load either dashboard in a running Grafana. The status stays `in-progress`
- 2026-12-26T22:17:51Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `a67f71501b2f03cd726b530f8f9285efbfa85613` for merging as a full review. Returned no findings. The findings are in
  `.reviews/0031-a-dashboard-for-counterfactuals/review-2026-12-26T221751Z-openai-gpt-6.2-sol.md`. Did not verify
  provisioning or behavior in a running Grafana.
- 2026-12-26T22:18:09Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `a67f715` for merging as a
  full review. Returned `C1`. The findings are in
  `.reviews/0031-a-dashboard-for-counterfactuals/review-2026-12-26T221742Z-openai-gpt-6.3-astra.md`. Did not verify
  provisioning, rendering, selector state or refresh in a running Grafana.
- 2026-12-26T22:18:31Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `a67f715` into one. Returned `C1`. Blocking findings: `C1`. The merged review is
  `.reviews/0031-a-dashboard-for-counterfactuals/merged-2026-12-26T221831Z-anthropic-claude-sonnet-5-6.md`, of the
  source reviews `review-2026-12-26T221751Z-openai-gpt-6.2-sol.md` and
  `review-2026-12-26T221742Z-openai-gpt-6.3-astra.md`. None was left out
- 2026-12-26T22:18:50Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `C1` of the merged review
  of `a67f715`, by the definition of the orchestrator: the selector test nests deeper than the standards allow. Added
  the task and the commit point of its fix to `plan.md`
- 2026-12-26T22:19:18Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C1`: none, the
  finding is how deep a test nests, and the test asserted the same before and after the fix, so no test can show it
  failing
- 2026-12-26T22:19:18Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, fixed `C1` in `de9bdac`. At
  `de9bdac` `npm test` in `agent/` passes with 826 tests and none skipped, and `npm run check-changes` passes. The
  status stays `in-progress`
- 2026-12-26T22:20:03Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at
  `aa6659e011b956bbe6c60649dc186f43553545ff` for merging as a delta review from
  `a67f71501b2f03cd726b530f8f9285efbfa85613`. Returned no open or new findings; verified the correction of `C1`. The
  findings are in `.reviews/0031-a-dashboard-for-counterfactuals/review-2026-12-26T222002Z-openai-gpt-6.2-sol.md`. Did
  not verify provisioning or behavior in a running Grafana.
- 2026-12-26T22:20:08Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `aa6659e` for merging as a
  delta review from `a67f715`. Returned no findings. The findings are in
  `.reviews/0031-a-dashboard-for-counterfactuals/review-2026-12-26T221953Z-openai-gpt-6.3-astra.md`. Did not verify the
  dashboards in a running Grafana.
- 2026-12-26T22:20:26Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `aa6659e` into one. Returned no open findings, and `C1` is corrected. Blocking findings: none. The merged review is
  `.reviews/0031-a-dashboard-for-counterfactuals/merged-2026-12-26T222026Z-anthropic-claude-sonnet-5-6.md`, of the
  source reviews `review-2026-12-26T222002Z-openai-gpt-6.2-sol.md` and
  `review-2026-12-26T221953Z-openai-gpt-6.3-astra.md`. None was left out
- 2026-12-26T22:21:40Z [human] set the unit to implemented, on the review at `aa6659e`. The status is `implemented`

## Amendments
