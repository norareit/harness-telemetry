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
- 2026-12-26T14:39:59Z [OpenCode, openai/gpt-6.3-astra] as the spec-reviewer, reviewed `spec.md` and `record.md` in full
  at `780fd054dd4d8f5e436f6c8618c96901b6eff2fb`. Returned `F1`, `F2`, `F3`, `F4`, `F5`, `F6`, `F7`, `F8`, `F9` and `F10`
  in `.reviews/0029-faster-counterfactual-panels/spec-review-2026-12-26T143920Z-openai-gpt-6.3-astra.md`. Could not
  independently verify the server data, settings, plans, timings or concurrent execution in Grafana.

## Amendments
