---
kind: bug
status: approved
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

## Amendments
