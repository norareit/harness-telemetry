---
kind: task
status: implemented
timestamp: 2026-12-24T13:54:31Z
supersedes:
---

# No refresh and seven days on Harness Units

The dashboard `harness-units` is open all day and seldom looked at. It runs its queries again every 5 minutes, over a
default time range of 90 days, and each run loads the server, see unit 0027.

The task: the dashboard `harness-units` no longer refreshes by itself, and its default time range is the last 7 days.
The reader can still pick another range and another refresh in Grafana. The test of the dashboard holds both values, and
the README's description of the dashboard names them where it names the old ones.

The dashboards `harness-usage` and `harness-runs` keep their refresh of 5 minutes and their ranges of 30 and 90 days.

## Beyond the request

None

## Log

- 2026-12-24T13:54:40Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, wrote the record, at the request of
  the human, who has the dashboard open all day, seldom looks at it, and asked for no refresh by itself and a default
  range of 7 days, as a task apart from unit 0027. That the dashboard meant is `harness-units` is the specifier's
  reading of the request. The status is `draft`
- 2026-12-24T14:04:54Z [human] approved the record. The status is `approved`
- 2026-12-24T14:05:27Z [Claude Code, anthropic/claude-opus-5-6] as the implementer, began the work, on the default
  branch rather than on a branch of the unit, as the human asked. The status is `in-progress`
- 2026-12-24T14:05:39Z [Claude Code, anthropic/claude-opus-5-6] as the implementer, set `refresh` of `harness-units` to
  empty, which is off in Grafana, and its default range to `now-7d`, in `f29c166`. The test of the dashboard holds both
  values and failed on the old refresh before the dashboard was changed. The README changed nowhere, since its
  description of the dashboard names neither the old refresh nor the old range. `npm test` in `agent/` passes on
  `f29c166`, 772 tests. The dashboard was not loaded in a Grafana
- 2026-12-24T14:05:41Z [Claude Code, anthropic/claude-fable-5-2] as the specifier, the human confirmed that the
  dashboard meant is `harness-units`. The record stays as written. The status stays `draft`
- 2026-12-24T14:07:11Z [OpenCode, openai/gpt-6.3-astra] as the reviewer, reviewed the unit at `9a14d04` as a full
  review. Returned `C1`. Blocking findings: none. The findings are in
  `.reviews/0028-no-refresh-and-seven-days-on-harness-units/review-2026-12-24T140650Z-openai-gpt-6.3-astra.md`. Did not
  verify the controls or refresh behavior in a running Grafana instance.
- 2026-12-24T14:11:13Z [Claude Code, anthropic/claude-opus-5-6] as the implementer, accepted `C1` and settled it with
  this entry: the specifier's entry of 2026-12-24T14:05:41Z is mistaken in saying that the status stays `draft`. The
  unit was approved and `in-progress` by then, and it still is `in-progress`. That entry is left as written
- 2026-12-24T14:11:32Z [human] set the unit to implemented by force on `master`, without the checks of the review. The
  status is `implemented`

## Amendments
