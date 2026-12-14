---
kind: bug
status: implemented
timestamp: 2026-12-14T12:45:08Z
supersedes:
---

# A pricing test that depends on the clock

## Log

- 2026-12-14T12:45:08Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec, at the request of the
  human, for the test that a run of unit 0022 saw fail. Reproduced it, 13 of 60 runs, and tried the fix in a copy, 0
  of 60. The status is `draft`
- 2026-12-14T12:45:18Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, found that the unit needs no plan: the
  fix is one step in one test
- 2026-12-14T12:48:16Z [human] approved the spec. The status is `approved`
- 2026-12-14T12:48:41Z [Claude Code, anthropic/claude-opus-5-5] as the planner, read the spec against the tree on the
  unit's branch and found that the fix needs no plan: it is one change in one test of `pricing.test.js`, which is also
  the regression test, followed by the check with the preloaded module that the spec asks to log. The test and the
  stamping of `priced_at` are as the spec describes them
- 2026-12-14T12:48:54Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-14T12:49:21Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, stopped the clock in the test with
  the mock timers, for `Date` alone, in `fbf7540`. With a preloaded module that makes every reading of `Date` at least a
  millisecond later than the one before, the test failed on `990d1bf`, without the fix, on `priced_at` alone, and passed
  on `fbf7540`. The working tree before that commit, with the same change, passed the test run by itself 60 of 60 times.
  On `fbf7540`, `npm test` in `agent/` passed 741 of 741, both without and with the module preloaded. No other test and
  no code of the agent changed
- 2026-12-14T12:50:38Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `119e3e2` for merging as a
  full review. Returned `C1`. The findings are in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125021Z-openai-gpt-6.3-astra.md`. Ran the full
  suite on Node 26.14.0 and checked the advancing clock on the focused test only, not the full suite or other Node
  versions.
- 2026-12-14T12:50:57Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `119e3e2` for merging as a
  full review. Returned `C1`. The findings are in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125042Z-openai-gpt-6.2-sol.md`. Did not repeat the
  60-run sample or the full suite with the preloaded clock.
- 2026-12-14T12:50:58Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `119e3e2` for merging as a full
  review. Returned `C1`. The findings are in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125043Z-openai-gpt-6.2-sol.md`.
- 2026-12-14T12:51:32Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `119e3e2` for merging as a full
  review. Returned `C1`. The findings are in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125131Z-openai-gpt-6.2-sol.md`. Verified the
  regression with an advancing clock in committed snapshots. The original desktop-client failure count is historical.
- 2026-12-14T12:51:58Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `119e3e2` into one. Returned `C1`. Blocking findings: `C1`. The merged review is
  `.reviews/0023-pricing-test-depends-on-the-clock/merged-2026-12-14T125158Z-anthropic-claude-sonnet-5-5.md`, of the
  source reviews `review-2026-12-14T125021Z-openai-gpt-6.3-astra.md`, `review-2026-12-14T125042Z-openai-gpt-6.2-sol.md`,
  `review-2026-12-14T125043Z-openai-gpt-6.2-sol.md` and `review-2026-12-14T125131Z-openai-gpt-6.2-sol.md`. None was left
  out
- 2026-12-14T12:52:20Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `C1`, by the definition
  of the orchestrator, and fixed it in `626d180`: the test context of the pricing test is named `context`. On `626d180`,
  `npm test` in `agent/` passed 741 of 741, both without and with a preloaded module that makes every reading of `Date`
  later than the one before
- 2026-12-14T12:53:01Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `beb9135` for merging as a
  delta review from `119e3e2`. Returned no findings. The findings are in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125248Z-openai-gpt-6.2-sol.md`. Did not repeat the
  full suite with the preloaded clock.
- 2026-12-14T12:53:02Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `beb9135` for merging as a
  delta review from `119e3e2`. Returned no findings. The review is in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125249Z-openai-gpt-6.3-astra.md`. Checked the
  advancing clock on the focused test only, not the full suite.
- 2026-12-14T12:53:07Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `beb9135` for merging as a
  delta review from `119e3e2`. Verified the correction of `C1` and returned no findings. The findings are in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125256Z-openai-gpt-6.2-sol.md`.
- 2026-12-14T12:53:17Z [Codex, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `beb9135` for merging as a
  delta review from `119e3e2`. Returned no findings. The review is in
  `.reviews/0023-pricing-test-depends-on-the-clock/review-2026-12-14T125317Z-openai-gpt-6.2-sol.md`.
- 2026-12-14T12:53:33Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `beb9135` into one. Returned no findings, and `C1` is corrected. Blocking findings: none. The merged review is
  `.reviews/0023-pricing-test-depends-on-the-clock/merged-2026-12-14T125333Z-anthropic-claude-sonnet-5-5.md`, of the
  source reviews `review-2026-12-14T125248Z-openai-gpt-6.2-sol.md`, `review-2026-12-14T125249Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-14T125256Z-openai-gpt-6.2-sol.md` and `review-2026-12-14T125317Z-openai-gpt-6.2-sol.md`. None was left
  out
- 2026-12-14T13:14:26Z [human] set the unit to implemented, on the review at `beb9135`. The status is `implemented`

## Amendments
