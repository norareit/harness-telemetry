---
kind: feature
status: implemented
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
- 2026-12-11T14:21:12Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the unit. Verified on
  d431dfc: `npm test` in `agent/` reports 569 pass, 0 fail, and the two new test files failed on 7cb2b39 before the
  migration and the dashboard existed. In throwaway `postgres:17-alpine` and `grafana/grafana:11.4.0` containers, since
  removed: migration 005 applied twice on the schema of master without error, and its view equals that of the new
  01-schema.sql in pg_get_viewdef. With synthetic events of two projects, a role with 2 runs in a week and a run that
  switched model, panels 1 to 3 returned only the role with 3 runs and the median of its first calls, panel 4 returned
  both roles, and panel 5 returned a path read in both projects with projects 2. Through the Grafana API, both
  dashboards loaded, and the five panel queries, the annotation (15 releases) and both variable queries ran without
  error. The release list matches `npm view agentrite time` for the 15 releases from 1.0.0 to 9.2.0. Not verified: the
  rendering in a browser, so the legends and the marker labels were not seen. Nothing was applied to the live
  installation
- 2026-12-11T14:39:34Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `27bfc94` as a full
  review. Returned `P1`, `P2`, `C1` and `C2`. Blocking findings: `P1`, `C1`, `C2`. The findings are in
  `.reviews/0017-a-dashboard-for-runs-and-reads/review-2026-12-11T143829Z-google-gemini-4-neon.md`. Could not verify
  `npm view agentrite time` (no network), Postgres migration and Grafana queries in containers (no Docker), or browser
  rendering of legends and marker labels
- 2026-12-11T14:41:40Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, applied the findings of the review
  of `27bfc94` in `0def9bb`. `P1`: the frontmatter status of the record is now `in-progress`. `P2`: the grouping test of
  panel 5 now requires the `GROUP BY r.path` line to end there. `C1`: the 123-character line of `dashboards.test.js` is
  split. `C2`: the em dash of its header comment is a colon. `npm test` in `agent/` reports 569 pass, 0 fail on
  `0def9bb`. A review after the fix is still needed
- 2026-12-11T14:54:29Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `9db853a` as a
  delta review from `27bfc94`. Verified `P1`, `P2`, `C1` and `C2` as corrected; returned no new findings. Blocking
  findings: none. The findings are in
  `.reviews/0017-a-dashboard-for-runs-and-reads/review-2026-12-11T145351Z-google-gemini-4-neon.md`. Still could not
  verify `npm view agentrite time` (no network), Postgres migration and Grafana queries in containers (no Docker), or
  browser rendering of legends and marker labels
- 2026-12-11T15:03:21Z [human] set the unit to implemented, on the review at `9db853a`. The status is `implemented`

## Amendments
