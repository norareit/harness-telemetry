---
kind: bug
status: implemented
timestamp: 2026-12-12T13:57:47Z
---

# 0020 The extra homes check counts the remainders of OpenCode 2

## Log

- 2026-12-12T13:57:48Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec of the undercount in
  `doctor`'s "extra homes" check that the spec review of unit 0019 brought up, at the human's request, after reproducing
  it with synthetic homes in a temporary directory. The status is `draft`
- 2026-12-12T14:00:16Z [human] approved the spec. The status is `approved`
- 2026-12-12T18:24:54Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan. The count the spec asks
  for is in the tree since unit 0019, as `countHomeDatabaseEvents`, so the fix is the check calling it
- 2026-12-12T18:25:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-12T18:25:53Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, committed the three regression
  tests as `ab26236` and the fix as `dd0c180`. On the tree of the tests, without the fix, `npm test` in `agent/`
  reported 634 passed and 2 failed: the home with a remainder beside messages, where the check said 2 of 3 stored
  events, and the home whose only event is a remainder, where it said 0 of 1
- 2026-12-12T18:25:53Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, ran on `dd0c180`: `npm test` in
  `agent/` reported 636 passed and 0 failed, and `npm run check-changes` passed. Against `origin/master`, the only file
  changed under `agent/src/` is `doctor.js`. Nothing was run against the live installation or its data. The unit awaits
  its review
- 2026-12-12T18:27:42Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `77d66dd` as a full review.
  Returned `C1`. Blocking findings: `C1`. The findings are in
  `.reviews/0020-extra-homes-count-remainders/review-2026-12-12T182724Z-openai-gpt-6.2-sol.md`. Did not independently
  verify the spec’s historical desktop client observation.
- 2026-12-12T18:28:02Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `C1`, as the definition
  of the orchestrator accepts it, and added its fix to the plan: the helper of the regression tests makes its home with
  the file's `homeDb` rather than writing the path of a home's database itself
- 2026-12-12T18:28:13Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `C1` in `cd2df98`. On
  `cd2df98`, `npm test` in `agent/` reported 636 passed and 0 failed, and `npm run check-changes` passed. On the tree
  committed there, with `agent/src/doctor.js` taken from `ab26236` for the run, `npm test` reported 634 passed and 2
  failed, the two regression tests, with 2 of 3 stored events and 0 of 1. The fix of `C1` awaits its review
- 2026-12-12T18:29:28Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `56c40dc` as a delta review
  from `77d66dd`. Returned `C1`. Blocking findings: `C1`. The findings are in
  `.reviews/0020-extra-homes-count-remainders/review-2026-12-12T182911Z-openai-gpt-6.2-sol.md`.
- 2026-12-12T18:29:43Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `C1` of the delta review
  of `56c40dc`, as the definition of the orchestrator accepts it, and added its fix to the plan: `homeDb` derives the
  directory of a home's database once
- 2026-12-12T18:29:50Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, fixed `C1` of the delta review in
  `b984839`. On `b984839`, `npm test` in `agent/` reported 636 passed and 0 failed, and `npm run check-changes` passed.
  On the tree committed there, with `agent/src/doctor.js` taken from `ab26236` for the run, `npm test` reported 634
  passed and 2 failed, the two regression tests, with 2 of 3 stored events and 0 of 1. The fix awaits its review
- 2026-12-12T18:30:39Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `e76b2c5` as a delta review
  from `56c40dc`. Returned no findings. Blocking findings: none. The findings are in
  `.reviews/0020-extra-homes-count-remainders/review-2026-12-12T183025Z-openai-gpt-6.2-sol.md`.
- 2026-12-12T18:37:44Z [human] set the unit to implemented, on the review at `e76b2c5`. The status is `implemented`

## Amendments
