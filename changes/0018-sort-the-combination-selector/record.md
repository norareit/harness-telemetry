---
kind: task
status: implemented
timestamp: 2026-12-11T15:23:55Z
---

# 0018 Sort the combination selector of the runs dashboard

## Description

The selector of harness and model on the `harness-runs` dashboard of unit 0017 lists every combination that occurs
among the runs, in alphabetical order, so the many combinations with one or two runs bury the ones with data.

The query of the variable `combination` in `server/grafana/dashboards/harness-runs.json` changes in two ways:

* It orders the combinations by their number of runs in `usage_run`, most first, and by name among equals, so that
  the combinations with the least data come last
* It leaves out a combination with fewer than 3 runs, the minimum a role needs in a week to be drawn on the three
  charts, since such a combination cannot show a point

The count is over all the runs of the combination, in every project and at any time, and not over the selected range or
projects: the selector is refreshed on load of the dashboard, as before. The first combination of the list is the
default, so the dashboard opens on the combination with the most runs.

`agent/test/dashboards.test.js` gains a test that the variable's query orders by the number of runs, descending, and
holds the minimum of 3. The change is put to use only after review, by syncing `server/grafana/` to the server as the
README describes.

## Beyond the request

1. A selector of the minimum number of runs shared by this query and the charts. It costs a dashboard variable used by
   four queries. Without it, the number 3 sits in four places of the dashboard file.

## Log

- 2026-12-11T15:23:55Z [Claude Code, anthropic/claude-sonnet-5-5] as the specifier, wrote the record of the task: the
  combination selector of the runs dashboard is ordered by the number of runs, most first, and leaves out a combination
  with fewer than 3 runs. The status is `draft`
- 2026-12-11T15:26:40Z [human] approved the record. The status is `approved`
- 2026-12-11T15:26:58Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, began the work, on `master` as the
  human asked, and not on a branch of the unit. The status is `in-progress`
- 2026-12-11T15:27:10Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, built the task on `master` as the
  human asked. The query of the `combination` variable orders by the number of runs, most first, and leaves out a
  combination with fewer than 3 runs. The test was seen failing on the commit before the change. A first version kept
  `DISTINCT` and Postgres refused it, so `DISTINCT` is dropped, since `GROUP BY` makes the rows unique. Verified on
  `29116b5`: `npm test` in `agent/` reports 570 pass, 0 fail, and the query returns 28 combinations from
  `claude-code · claude-opus-5-5` down, run read-only against the live database. Not verified: the dropdown in Grafana.
  The server is not synced, which waits for the review
- 2026-12-11T15:34:10Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `af144ac` as a full
  review. Returned `C1`. Blocking findings: none. The findings are in
  `.reviews/0018-sort-the-combination-selector/review-2026-12-11T153307Z-google-gemini-4-neon.md`. Could not verify the
  query against Postgres, the dropdown in Grafana, or the server stack
- 2026-12-11T15:39:34Z [Claude Code, anthropic/claude-sonnet-5-5] as the implementer, applied `C1` of the review of
  `af144ac` in `aa155d3`: the test of the combination query now rejects `DISTINCT`. The test failed with `DISTINCT` put
  back into the query in a working copy, since reverted, and `npm test` in `agent/` reports 570 pass, 0 fail on
  `aa155d3`. A review after the fix is still needed
- 2026-12-11T15:59:19Z [Antigravity CLI, google/gemini-4-neon] as the reviewer, reviewed the unit at `1072bb5` as a
  delta review from `af144ac`. Verified `C1` as corrected; returned no new findings. Blocking findings: none. The
  findings are in `.reviews/0018-sort-the-combination-selector/review-2026-12-11T155834Z-google-gemini-4-neon.md`. Still
  could not verify the query against Postgres, the dropdown in Grafana, or the server stack
- 2026-12-11T16:06:28Z [human] set the unit to implemented, on the review at `1072bb5`. The status is `implemented`

## Amendments
