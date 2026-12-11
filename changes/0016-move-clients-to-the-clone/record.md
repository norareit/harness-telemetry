---
kind: task
status: in-progress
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

## Amendments
