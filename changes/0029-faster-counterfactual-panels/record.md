---
kind: feature
status: draft
timestamp: 2026-12-24T14:38:16Z
supersedes:
---

# Faster counterfactual panels

## Log

- 2026-12-24T14:39:21Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the spec, at the request of the
  human, who left item 1 of "Beyond the request" of unit 0027 out of that unit and asked for it as a unit of its own:
  the three panels of `harness-usage` that compare scenarios each read the whole of `usage_scenario`, as measured on the
  server on 2026-12-24 with `EXPLAIN ANALYZE`, reading only. The kind is a feature, since nothing fails and the unit
  keeps the dashboard from slowing down as usage is added. The spec has sums stored per hour and kept by the database,
  and bounds of 0.5 seconds that are chosen and not yet achieved. Nothing further was measured for it. Unit 0027 is
  `draft`, so the two migrations are not ordered yet. The status is `draft`

## Amendments
