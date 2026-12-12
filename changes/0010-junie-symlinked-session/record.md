---
kind: bug
status: implemented
timestamp: 2026-12-07T23:21:43Z
---

# A Junie session reached through a symlink keeps its keys

## Log

- 2026-12-07T23:21:44Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec of the bug the
  implementer of unit 0002 noted in the Junie source of unit 0001, at the human's request, after reproducing it on
  master in a temporary directory. The reproduction showed it counts the first responses twice, under a new session id,
  beyond the second resume point the note named. The status is `draft`
- 2026-12-12T20:54:18Z [human] approved the spec. The status is `approved`
- 2026-12-12T21:01:32Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote `plan.md` against the tree at
  `3c96189`, after trying the fix and drafts of its tests there and reverting them
- 2026-12-12T21:02:02Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`
- 2026-12-12T21:02:39Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the plan. At `cd5f3c0`, the
  tests without the fix, `npm test` in `agent/` reported 642 tests, 638 passing and 4 failing: the renamed link, the
  link replaced through a second link, the link in an extra home and the name `doctor` gives a session. At `95dc625`,
  with the fix, it reported 642 passing and none failing or skipped. The spec's steps, run through `sync --no-ship` at
  `95dc625` with a temporary `HOME`, configuration and data directory, gave `session-261203-170829-abcd/0:0` and
  `/370:0` in the outbox and one row in `cc_cursor`. Nothing touched the live installation
- 2026-12-12T21:04:51Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `214692a` for merging as a full
  review. Returned `S1`, `S2` and `S3`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T210433Z-openai-gpt-6.2-sol.md`. Did not run a concurrent
  link-change test for `doctor` or use the live installation.
- 2026-12-12T21:05:09Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `214692a` for merging as a
  full review. Returned `S1`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T210444Z-openai-gpt-6.3-astra.md`.
- 2026-12-12T21:07:09Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `214692a` for
  merging as a full review. Returned `S1`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T210649Z-google-gemini-4-neon.md`
- 2026-12-12T21:07:09Z [Claude Code, anthropic/claude-fable-5-2] as the reviewer, reviewed the unit at `214692a` for
  merging, as a full review, since the run held no review before it. Returned `S1`, `S2` and `C1`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T210624Z-anthropic-claude-fable-5-2.md`. Did not verify that
  nothing touched the live installation
- 2026-12-12T21:07:56Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `214692a` into one. Returned `S1`, `S2`, `S3`, `S4`, `S5` and `C1`. Blocking findings: `S1`, `S2`, `S3`. The merged
  review is `.reviews/0010-junie-symlinked-session/merged-2026-12-12T210756Z-anthropic-claude-sonnet-5-5.md`, of the
  source reviews `review-2026-12-12T210433Z-openai-gpt-6.2-sol.md`, `review-2026-12-12T210444Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-12T210649Z-google-gemini-4-neon.md` and `review-2026-12-12T210624Z-anthropic-claude-fable-5-2.md`.
  Left no source review out
- 2026-12-12T21:10:07Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S1`, `S2`, `S3`, `S5`
  and `C1` of the merged review of `214692a`, as accepted by the definition of the orchestrator and not as a decision of
  the human, and added their tasks and tests to `plan.md`, which had decided against `S1` and left out the cases of
  `S2`, `S3` and `S5`
- 2026-12-12T21:10:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `S4`: the
  README is the source of truth for the project and already said what `session_id` is, so without the two sentences it
  would not describe what requirements 1 and 2 make true. Both source reviews that raised it found them accurate and no
  existing text removed
- 2026-12-12T21:10:27Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, applied the accepted findings. At
  `35ec818`, the tests without the fixes, `npm test` in `agent/` reported 647 tests, 642 passing and 5 failing: the link
  of another name, the resume point stored under the listed path for a relative root, a symlinked root and a linked
  `events.jsonl`, and the path `doctor` checks. At `985e2aa`, with the fixes, it reported 647 passing and none failing
  or skipped. The spec's steps were last run through `sync` at `95dc625`; since then the unit tests alone cover them.
  Nothing touched the live installation
- 2026-12-12T21:13:18Z [human] decided the proposed decline of `S4`: declined
- 2026-12-12T21:15:04Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `8c893e5` for merging as a
  delta review from `214692a`. Returned `S2`, `S5`, `S6`, `P1` and `C2`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T211443Z-openai-gpt-6.2-sol.md`. Ran the full suite in an
  isolated checkout; did not use the live installation.
- 2026-12-12T21:15:51Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `8c893e5` for merging as a
  delta review from `214692a`. Returned `S6`, `S7` and `P1`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T211515Z-openai-gpt-6.3-astra.md`. Ran the suites in isolated
  copies with the locked dependencies because the shared checkout lacked `pg`.
- 2026-12-12T21:15:57Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `8c893e5` for
  merging as a delta review from `214692a`. Returned `P1`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T211535Z-google-gemini-4-neon.md`
- 2026-12-12T21:16:39Z [Claude Code, anthropic/claude-fable-5-2] as the reviewer, reviewed the unit at `8c893e5` for
  merging, as a delta review from `214692a`. Returned `P1`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T211614Z-anthropic-claude-fable-5-2.md`. Ran the suites on
  copies of the commits outside the working tree, where `agent/node_modules` was missing. Did not verify that nothing
  touched the live installation
- 2026-12-12T21:17:20Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `8c893e5` into one. Returned `S2`, `S5`, `S6`, `P1` and `C2`. Blocking findings: `S2`, `S5`, `S6`, `C2`. The merged
  review is `.reviews/0010-junie-symlinked-session/merged-2026-12-12T211720Z-anthropic-claude-sonnet-5-5.md`, of the
  source reviews `review-2026-12-12T211443Z-openai-gpt-6.2-sol.md`, `review-2026-12-12T211515Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-12T211535Z-google-gemini-4-neon.md` and `review-2026-12-12T211614Z-anthropic-claude-fable-5-2.md`.
  Left no source review out
- 2026-12-12T21:18:20Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `S2`, `S5`, `S6`, `P1`
  and `C2` of the merged review of `8c893e5`, as accepted by the definition of the orchestrator and not as a decision of
  the human, added their tasks to `plan.md` and brought its older parts up to date (`P1`). `agent/node_modules` was
  missing from the checkout, so `npm ci` in `agent/` restored it
- 2026-12-12T21:19:02Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, applied the accepted findings of
  the review of `8c893e5`. At `8ac6841`, the tests without the fixes, `npm test` in `agent/` reported 648 tests, 644
  passing and 4 failing: the resume point under the listed path for a relative root, a symlinked root and a linked
  `events.jsonl`, each not stored under the real path after a run with nothing appended, and the link to a regular file.
  At `d28e606`, with the fixes, it reported 648 passing and none failing or skipped, and the spec's steps, run through
  `sync --no-ship` with a temporary `HOME`, configuration and data directory, gave `session-261203-170829-abcd/0:0` and
  `/370:0` in the outbox and one row in `cc_cursor`. `C2` is a restructuring of `doctor.js` with no test of its own.
  Nothing touched the live installation. No review has seen these fixes
- 2026-12-12T21:20:35Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `09a7d0f` for merging as a
  delta review from `8c893e5`. Returned `P1` and `C3`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T212018Z-openai-gpt-6.2-sol.md`. Ran the full suite and
  checked the cursor migrations in disposable copies; did not use the live installation.
- 2026-12-12T21:20:48Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `09a7d0f` for merging as a
  delta review from `8c893e5`. Returned `C3`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T212025Z-openai-gpt-6.3-astra.md`.
- 2026-12-12T21:21:02Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `09a7d0f` for
  merging as a delta review from `8c893e5`. Returned no findings. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T212047Z-google-gemini-4-neon.md`
- 2026-12-12T21:21:28Z [Claude Code, anthropic/claude-fable-5-2] as the reviewer, reviewed the unit at `09a7d0f` for
  merging, as a delta review from `8c893e5`. Returned `C3`. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T212101Z-anthropic-claude-fable-5-2.md`. Did not verify that
  nothing touched the live installation
- 2026-12-12T21:21:57Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `09a7d0f` into one. Returned `P1` and `C3`. Blocking findings: `C3`. The merged review is
  `.reviews/0010-junie-symlinked-session/merged-2026-12-12T212157Z-anthropic-claude-sonnet-5-5.md`, of the source
  reviews `review-2026-12-12T212018Z-openai-gpt-6.2-sol.md`, `review-2026-12-12T212025Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-12T212047Z-google-gemini-4-neon.md` and `review-2026-12-12T212101Z-anthropic-claude-fable-5-2.md`.
  Left no source review out
- 2026-12-12T21:37:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted `P1` of the merged review
  of `09a7d0f`, as accepted by the definition of the orchestrator and not as a decision of the human, and marked in
  "Verification" of `plan.md` which checks are those of the first build
- 2026-12-12T21:37:08Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, proposed to decline `C3`: the
  finding is right that `d28e606` holds both the changes of behavior and the restructuring of `doctor.js`, but no later
  commit can separate them. Only rewriting the history of the branch would, which changes the commit ids that the log
  entries and reviews of this unit name, and the sources of the finding found no fault in the resulting code. Declining
  it records the exception to the standards for this one commit
- 2026-12-12T21:39:26Z [human] decided the proposed decline of `C3`: declined. Commit `d28e606` stays as it is, as an
  exception to the rule that a commit does not mix refactoring and behavior
- 2026-12-12T21:40:02Z [Junie, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `13acdf7` for merging as a
  delta review from `09a7d0f`. Returned no findings. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T213948Z-openai-gpt-6.2-sol.md`. Ran the full agent suite in
  an isolated checkout. Did not rerun the disposable CLI scenarios or use the live installation.
- 2026-12-12T21:40:03Z [Claude Code, anthropic/claude-fable-5-2] as the reviewer, reviewed the unit at `13acdf7` for
  merging, as a delta review from `09a7d0f`. Returned no findings. The review is in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T213950Z-anthropic-claude-fable-5-2.md`. Ran the suite on a
  copy of the commit outside the working tree, where `agent/node_modules` was missing. Did not verify that nothing
  touched the live installation
- 2026-12-12T21:40:14Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `13acdf7` for merging as a
  delta review from `09a7d0f`. Returned no findings. The review is in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T213957Z-openai-gpt-6.3-astra.md`. Ran the agent suite in an
  isolated copy with locked dependencies because the shared checkout lacked `pg`.
- 2026-12-12T21:40:19Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `13acdf7` for
  merging as a delta review from `09a7d0f`. Returned no findings. The findings are in
  `.reviews/0010-junie-symlinked-session/review-2026-12-12T214005Z-google-gemini-4-neon.md`
- 2026-12-12T21:40:39Z [Claude Code, anthropic/claude-sonnet-5-5] as the review-merger, merged the reviews of the unit
  at `13acdf7` into one. Returned no findings. Blocking findings: none. The merged review is
  `.reviews/0010-junie-symlinked-session/merged-2026-12-12T214039Z-anthropic-claude-sonnet-5-5.md`, of the source
  reviews `review-2026-12-12T213948Z-openai-gpt-6.2-sol.md`, `review-2026-12-12T213957Z-openai-gpt-6.3-astra.md`,
  `review-2026-12-12T214005Z-google-gemini-4-neon.md` and `review-2026-12-12T213950Z-anthropic-claude-fable-5-2.md`.
  Left no source review out
- 2026-12-12T21:44:25Z [human] set the unit to implemented, on the review at `13acdf7`. The status is `implemented`

## Amendments
