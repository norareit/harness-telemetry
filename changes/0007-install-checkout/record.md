---
kind: bug
status: implemented
timestamp: 2026-12-05T19:26:25Z
---

# The installed agent runs from a checkout of its own

## Log

- 2026-12-05T19:26:25Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec from the installation
  on the desktop client and the units in `agent/install/`. The status is `draft`
- 2026-12-11T00:29:09Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, took BTR1 into the spec on the human's
  request, as R7: a `doctor` check that fails when the agent does not run from a clone on `master` level with its
  `origin`. Added R8 on the human's request: before the unit is set to `implemented`, a task unit exists that moves the
  desktop client and the laptop to the new installation. Added the usage decision and two decisions on R7 and R8, and
  narrowed the non-goal on moving the devices. The status stays `draft`
- 2026-12-11T00:30:56Z [human] approved the spec. The status is `approved`
- 2026-12-11T11:06:45Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan against the tree of the
  unit's branch at 870d06a. The `doctor` check of R7 is a module of its own, `installation.js`, tested over throwaway
  repositories. The task unit of R8 is written by the specifier on `master`, not on this branch. The status stays
  `approved`
- 2026-12-11T11:07:03Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work from the plan. The
  status is `in-progress`
- 2026-12-11T11:08:19Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the unit in three commits
  (de88793 tests, abca233 units and the check, then the README and AGENTS.md). At de88793 the tests of install,
  installation and CHECK_NAMES failed (5 failures) as planned. On the final tree `npm test` in `agent/` reported 525
  pass, 0 fail after `npm ci` there. In a scratch clone on `master` with no `master` on its origin,
  `inspectInstallation` passed with the comparison skipped, and after `git switch -c other` it failed naming `other`.
  The task unit of R8 is not written: it is a commit on `master`, outside this branch, so its plan task stays open and
  the status stays `in-progress`
- 2026-12-11T11:11:42Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `4d991e7` as a full review.
  Returned `S1`, `S2`, `S3`, `S4`, `C1`, `C2`, `C3` and `C4`. Blocking findings: `S1`, `S2`, `S3`, `S4`, `C1`, `C2`,
  `C3`, `C4`. The findings are in `.reviews/0007-install-checkout/review-2026-12-11T111050Z-openai-gpt-6.2-sol.md`. Did
  not verify the native scheduler reloads, the live client migrations or the host default branch for R8.
- 2026-12-11T11:12:43Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted by the definition of the
  orchestrator and fixed `S1`, `S2`, `S3`, `S4`, `C1`, `C2`, `C3` and `C4` of the review of `4d991e7`, in the commit
  that follows it: `mkdir -p ~/.local/bin` before the link, the check requires the clone's top to be the agent's
  directory, the branch is read as a full ref, the macOS update boots the agent out first, the Linux update restarts the
  timer again, the test fixtures use canonical paths, an end-to-end test runs `doctor --only installation` through a
  link from another directory, and the em dashes are gone. The two new regression tests (same-named tag, directory
  inside another repository) failed on the previous `installation.js` and pass now. `npm test` in `agent/` reported 528
  pass, 0 fail, and the installation tests passed with `TMPDIR` under a symlink. The macOS steps were not run. The
  status stays `in-progress`
- 2026-12-11T11:14:40Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `0ca063f` as a delta review
  from `4d991e7`. Returned `P1`, `C5` and `C6`. Blocking findings: `C5`, `C6`. The findings are in
  `.reviews/0007-install-checkout/review-2026-12-11T111409Z-openai-gpt-6.2-sol.md`. Did not verify the native scheduler
  reloads, live client migrations or the host default branch for R8.
- 2026-12-11T11:15:04Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, accepted by the definition of the
  orchestrator and fixed `P1`, `C5` and `C6` of the review of `0ca063f`, in the commit before this entry: the plan now
  names the validated top level, the full ref and the added work and tests, the end-to-end test decodes the file URL
  with `fileURLToPath`, and the remote query uses the same `MASTER` constant. `npm test` in `agent/` reported 528 pass,
  0 fail, and the installation tests passed in a copy of `agent/` under a path with a space. The status stays
  `in-progress`
- 2026-12-11T11:15:56Z [OpenCode, openai/gpt-6.2-sol] as the reviewer, reviewed the unit at `4860ce9` as a delta review
  from `0ca063f`. Returned `P1`. Blocking findings: none. The findings are in
  `.reviews/0007-install-checkout/review-2026-12-11T111539Z-openai-gpt-6.2-sol.md`. Did not verify the native scheduler
  reloads, live client migrations or the host default branch for R8.
- 2026-12-11T11:20:35Z [Claude Code, anthropic/claude-opus-5-5] as the implementer, had the specifier write the task
  unit of R8, `changes/0016-move-clients-to-the-clone/`, whose record is committed on `master` in `45e77d7`, and ticked
  the last task of the plan. The status stays `in-progress`
- 2026-12-11T11:32:49Z [human] set the unit to implemented, on the review at `4860ce9`. The status is `implemented`

## Amendments
