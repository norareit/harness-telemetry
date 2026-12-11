---
kind: feature
status: approved
timestamp: 2026-12-11T11:25:32Z
---

# 0017 A dashboard for runs and reads

## Log

- 2026-12-11T11:25:33Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, wrote the spec: the run and read
  panels of unit 0012 move to a dashboard of their own, with a selector of harness and model and one of project, a
  minimum number of runs per point, AgentRite releases marked at their npm publication dates, and a rule in AGENTS.md
  that keeps that list current. The status is `draft`
- 2026-12-11T11:41:35Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed spec.md and record.md in
  full at b6376a9. Findings: F1, F2, F3, F4, saved in
  .reviews/0017-a-dashboard-for-runs-and-reads/spec-review-2026-12-11T114045Z-google-gemini-4-neon.md. Could not check
  npm view agentrite time (no network access)
- 2026-12-11T12:13:21Z [Claude Code, anthropic/claude-opus-5-5] as the specifier, revised the spec on the findings of
  the spec review, with the choices the human made. F1: a project is the last segment of its stored path, as on the
  harness-usage dashboard, recorded with its limitation. F2: the minimum is 3 runs, recorded with the data it rests on.
  F3: the run counts are a fourth chart below the three. F4: the list holds every release of agentrite on npm, the first
  of which is later than the earliest run. BTR1 and BTR2 are left out. The status stays `draft`
- 2026-12-11T12:15:09Z [Antigravity CLI, google/gemini-4-neon] as the spec-reviewer, reviewed spec.md and record.md as a
  delta at 9ea21bd from b6376a9. Verified F1, F2, F3, F4 as corrected. No findings, saved in
  .reviews/0017-a-dashboard-for-runs-and-reads/spec-review-2026-12-11T121426Z-google-gemini-4-neon.md. Could not check
  npm view agentrite time or live Postgres figures (no network or live DB access)
- 2026-12-11T12:17:50Z [human] approved the spec. The status is `approved`
- 2026-12-11T14:18:04Z [Claude Code, anthropic/claude-opus-5-5] as the planner, wrote the plan: the view usage_run gains
  the model of the first call by migration 005, the four panels of 0012 move to a new dashboard harness-runs with a
  harness and model selector, a project selector, a fourth chart of runs per week and the AgentRite releases up to 9.2.0
  as an annotation, with a structural test of both dashboards
- 2026-12-11T14:18:59Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work. The status is
  `in-progress`

## Amendments
