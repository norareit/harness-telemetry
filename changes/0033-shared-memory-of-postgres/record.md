---
kind: bug
status: implemented
timestamp: 2027-01-01T22:34:21Z
supersedes:
---

# Shared memory of Postgres

## Log

- 2027-01-01T22:34:21Z [Claude Code, anthropic/claude-opus-5-6] as the specifier, wrote the spec, at the request of the
  human, who reported the error on the dashboard and chose a default of 512 MB that the site can override. The cause is
  inferred and not measured on the server. The status is `draft`
- 2027-01-01T22:36:11Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `5585c81`. Returned `F1`, `F2`, `F3` and `F4`. The findings are in
  `.reviews/0033-shared-memory-of-postgres/spec-review-2027-01-01T223549Z-openai-gpt-6.3-astra.md`. Could not verify the
  live container limit, the plan and concurrent load at the time of the error or the original request beyond the record.
- 2027-01-01T22:39:43Z [Claude Code, anthropic/claude-opus-5-6] as the specifier, revised the spec for `F1` to `F4`, all
  accepted, at the request of the human to process the findings. They correct statements of the context, the root cause
  and the decisions, and change no requirement. The status stays `draft`
- 2027-01-01T22:40:38Z [Claude Code, anthropic/claude-opus-5-6] as the specifier, records that the human ran
  `df -h /dev/shm` in the container of Postgres on the server, rpi5: the size is 64 MB, with 5 MB in use at that moment.
  This confirms the limit that the root cause assumes
- 2027-01-01T22:41:33Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` at
  `a2bed9a` as a delta from `5585c81`. No findings. The review is in
  `.reviews/0033-shared-memory-of-postgres/spec-review-2027-01-01T224119Z-openai-gpt-6.3-astra.md`. Could not
  independently verify the reported server measurement or the load at the time of the incident.
- 2027-01-01T22:42:31Z [human] approved the spec. The status is `approved`
- 2027-01-01T22:43:47Z [Claude Code, anthropic/claude-opus-5-6] as the planner, wrote `plan.md`. The fix needs a plan,
  since it has a regression test, the compose file, the example of the configuration and the README. Docker is not
  available in the sandbox, so the plan leaves the check of a real container to the human where the implementer cannot
  make it. The status stays `approved`
- 2027-01-01T22:44:03Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, began the work. The status is
  `in-progress`
- 2027-01-01T22:44:53Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, built the plan. At `7da44e9`, the
  tests without the fix, `agent/test/server-stack.test.js` failed in its 2 new tests, each for the missing setting, and
  its 3 others passed. At `158b1b5`, `npm test` in `agent/` passed 858 of 858 tests, and `npm run check-changes` and
  `npx rumdl check` on `README.md` and the unit's Markdown files reported nothing. The Docker check under "Verification"
  of `plan.md` was not made, since the sandbox has no Docker: its box is ticked for leaving it to the human, so what a
  real container gets is not verified
- 2027-01-01T22:45:50Z [Claude Code, anthropic/claude-opus-5-6] as the reviewer, reviewed the unit at `f0a14b6` for
  merging, as a full review. No findings. The review is in
  `.reviews/0033-shared-memory-of-postgres/review-2027-01-01T224550Z-anthropic-claude-opus-5-6.md`. Did not verify what
  Docker Compose renders or the size of `/dev/shm` in a real container, since Docker is not available in the sandbox
- 2027-01-01T22:46:30Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `f0a14b6` for merging as a
  full review. Returned `C1`. The findings are in
  `.reviews/0033-shared-memory-of-postgres/review-2027-01-01T224625Z-openai-gpt-6.2-sol.md`. Did not verify the actual
  container size or the workload at the time of the reported failure.
- 2027-01-01T22:46:43Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `f0a14b6` for merging as a
  full review. Returned `C1`. The findings are in
  `.reviews/0033-shared-memory-of-postgres/review-2027-01-01T224620Z-openai-gpt-6.3-astra.md`. Docker was unavailable,
  so I could not verify the rendered sizes or the container mount. I did not reproduce the dashboard error.
- 2027-01-01T22:47:08Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `f0a14b6` into one. Returned `C1`. Blocking findings: `C1`. The merged review is
  `.reviews/0033-shared-memory-of-postgres/merged-2027-01-01T224708Z-anthropic-claude-sonnet-5-6.md`, of the source
  reviews `review-2027-01-01T224550Z-anthropic-claude-opus-5-6.md`, `review-2027-01-01T224625Z-openai-gpt-6.2-sol.md`
  and `review-2027-01-01T224620Z-openai-gpt-6.3-astra.md`. None was left out
- 2027-01-01T22:47:51Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, accepted `C1`, by the definition
  of the orchestrator, which accepts from round 2 the findings the implementer agrees with, and not by a decision of the
  human. Removed the two comments it names, and the comment of the same kind above `postgresService`, in `3338402`. At
  `3338402`, `npm test` in `agent/` passed 858 of 858 tests and `npm run check-changes` reported nothing
- 2027-01-01T22:47:51Z [Claude Code, anthropic/claude-sonnet-5-6] as the implementer, regression run of `C1`: none,
  since the finding is about comments, whose removal changes nothing a test can observe
- 2027-01-01T22:48:38Z [Claude Code, anthropic/claude-opus-5-6] as the reviewer, reviewed the unit at `35f6317` for
  merging, as a delta review from `f0a14b6`. No findings. The review is in
  `.reviews/0033-shared-memory-of-postgres/review-2027-01-01T224838Z-anthropic-claude-opus-5-6.md`. Did not verify what
  Docker Compose renders or the size of `/dev/shm` in a real container, since Docker is not available in the sandbox
- 2027-01-01T22:48:50Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `35f6317` for merging as a
  delta review from `f0a14b6`. No open findings. The review is in
  `.reviews/0033-shared-memory-of-postgres/review-2027-01-01T224850Z-openai-gpt-6.2-sol.md`. Did not verify the rendered
  Docker Compose sizes or the actual container mount.
- 2027-01-01T22:48:51Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `35f6317` for merging as a
  delta review from `f0a14b6`. Verified the correction of `C1`. No findings. The review is in
  `.reviews/0033-shared-memory-of-postgres/review-2027-01-01T224834Z-openai-gpt-6.3-astra.md`. Docker was unavailable,
  so I could not verify the rendered sizes or the container mount.
- 2027-01-01T22:49:08Z [Claude Code, anthropic/claude-sonnet-5-6] as the review-merger, merged the reviews of the unit
  at `35f6317` into one. `C1` is corrected and no finding is open. Blocking findings: none. The merged review is
  `.reviews/0033-shared-memory-of-postgres/merged-2027-01-01T224908Z-anthropic-claude-sonnet-5-6.md`, of the source
  reviews `review-2027-01-01T224838Z-anthropic-claude-opus-5-6.md`, `review-2027-01-01T224850Z-openai-gpt-6.2-sol.md`
  and `review-2027-01-01T224834Z-openai-gpt-6.3-astra.md`. None was left out
- 2027-01-01T22:50:46Z [human] set the unit to implemented, on the review at `35f6317`. The status is `implemented`

## Amendments
