---
kind: task
status: implemented
timestamp: 2026-12-11T11:20:23Z
---

# 0016 Move the client devices to the clone

## Log

- 2026-12-11T11:20:23Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote this record, as task R8 of the
  plan of unit 0007 requires. A task: the steps are those the README of unit 0007 gives, and the work needs no decision.
  The two existing client devices, each installed from the development checkout, are moved to the clone at
  `~/.local/lib/harness-telemetry` by the steps of the README's "Moving an existing device to the clone": on Linux, the
  timers stopped, the clone made from `master`, `npm ci` run in its `agent/`, the units copied from the clone and
  reloaded, the `~/.local/bin/harness-usage` link pointed at the clone and the timers started; on macOS, the `launchctl`
  steps the README names in their place. The config in `~/.config/harness-usage` and the data in
  `~/.local/share/harness-usage` are not touched. On each device, `harness-usage doctor` is then run and passes, its
  `installation` check included, and the result is logged here with the device it was run on. The work is carried out
  only after unit 0007 is reviewed and merged into `master`, since the clone is made from `master` and the
  `installation` check is part of that unit. The status is `draft`
- 2026-12-11T12:51:15Z [human] approved the record. The status is `approved`
- 2026-12-11T12:52:47Z [Claude Code, anthropic/claude-fable-5-2] began the work. The human decided that the task is
  recorded on `master` and not on a branch of its own: it changes no file of the repository but this record. The human
  runs the steps of the README on each device, and this session keeps the record from the results the human reports. The
  status is `in-progress`
- 2026-12-11T12:55:54Z [Claude Code, anthropic/claude-fable-5-2] recorded the move of the desktop client (`budgie`),
  which the human carried out by the steps of the README's "Moving an existing device to the clone" for Linux. Read on
  the device afterwards: `~/.local/bin/harness-usage` resolves to
  `~/.local/lib/harness-telemetry/agent/bin/harness-usage`, the `ExecStart` of `harness-usage.service` and of
  `harness-db-pull.service` name the clone, both timers are active, and the clone is on `master` at `8b2a366`. The human
  ran `harness-usage doctor` there and reported its output: 26 of 28 checks passed. `installation` passed, with
  `/home/stef/.local/lib/harness-telemetry at master 8b2a366, level with or ahead of origin`, and so did
  `feature flags`, with `reads=true`, `last sync` and `last ship`. Two checks failed, neither on the installation:
  `opencode reconciliation`, with 403 of 434 sessions of the 2.x tables reconciling, which is what the draft bug 0014
  describes, and `no unpriced billable events`, with 4 events of `anthropic/claude-sonnet-5-5-low` without a rate card.
  Whether the two failed before the move was not checked. The laptop is still to be moved
- 2026-12-11T13:58:06Z [Claude Code, anthropic/claude-fable-5-2] recorded the move of the laptop, a macOS device, which
  the human carried out by the steps of the README's "Moving an existing device to the clone" with the `launchctl` steps
  it names for macOS, after pulling `master` in the development checkout there and setting `features.reads` to `true` in
  its configuration. The human reported that `harness-usage doctor` on the laptop passed with every check, the
  `installation` check among them. This session cannot reach the laptop and saw none of its output, so the count of
  checks, the commit of its clone and its device name are not recorded. Both client devices are moved
- 2026-12-11T13:59:39Z [human] set the unit to implemented by hand, recorded by Claude Code at the human's request,
  since `agentrite complete` does not yet run for a unit on `master`. No review was made: the work changed no file of
  the repository but this record. The status is `implemented`

## Amendments
