---
kind: task
status: approved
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

## Amendments
