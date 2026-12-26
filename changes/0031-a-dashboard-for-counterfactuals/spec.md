# A dashboard for counterfactuals

## Context

The dashboard `harness-usage` shows what the stored usage cost, and ends in four panels of another kind: three that
compare that cost with the cost stored for each scenario, a scenario since retired whose rows are still stored included,
"Counterfactual cost over time"
(panel 40), "What the local model is saving" (panel 41) and "Cheapest alternative per project" (panel 42), and
"Effective rates applied, by model" (panel 43), below them. Unit 0029 made the three comparisons fast. The human now
wants the four on a dashboard of their own, so that whatever they cost or however they fail, the usage dashboard is
not affected by them. Unit 0017 did the same for the panels of runs and reads.

## Requirements

1. Panels 40, 41, 42 and 43 are on a new dashboard, `harness-counterfactuals`, titled "Harness Counterfactuals",
   provisioned from a file of its own beside those of the other dashboards. The dashboard `harness-usage` no longer
   holds them.
2. Each of the four panels is on the new dashboard as it was on `harness-usage`: its number, title, description,
   kind, options and queries are equal, and only its place on the page differs. No query changes.
3. The four panels keep their order and their widths: panel 40 at the top over the full width, panels 41 and 42
   side by side below it, and panel 43 below those over the full width.
4. The new dashboard has the selectors of the device, the harness and the model, each equal to that of
   `harness-usage`, and the four panels show only what is selected, as now.
5. The new dashboard opens on the last 30 days, shows times in the time zone of the browser, as `harness-usage`
   does, and does not refresh on its own.
6. Everything else of `harness-usage` stays as it is: its other panels with their places, its selectors, its time
   range and its refresh.
7. The README names the new dashboard and what it shows where it describes the provisioned dashboards, and names it
   in place of `harness-usage` where it says which panels read the sums of unit 0029.
8. Tests hold requirements 1 to 6 on the two files. The tests of unit 0029 that run the queries of panels 40, 41
   and 42 against a database run them from the new dashboard. No test of the tree fails or is skipped because the
   panels moved, see the decision on the check of unit 0029.

## Decisions

* **Supported usage.** The human opens `harness-usage` to follow spend and tokens, and opens the new dashboard when
  weighing another model or provider. Opening or refreshing one dashboard sends none of the queries of the other, and an
  error in a panel of one does not
  show on the other. That is what the unit promises. Both read the same Postgres, so while both are open a query of
  one can still take time from the other, and the unit does not keep the two apart in the database.
* **All four panels move, the rates too.** Panel 43 shows the rates that were applied to the stored usage and is no
  comparison with a scenario, but the human asked for the four, and it is what the comparisons are read against.
  `harness-usage` then ends with "Top sessions by cost".
* **The panels keep their numbers.** Unit 0029 and the README refer to panels 40, 41 and 42, and those references
  keep naming the same panels on the new dashboard.
* **The same selectors, and no shared state.** The three selectors are those the queries already use. A choice made
  on one dashboard does not carry over to the other, since the two have no links. See item 1 of "Beyond the request".
* **No refresh.** The comparisons are looked at for a decision and not watched, as the human decided for
  `harness-units` in unit 0028, and a dashboard that is left open then asks nothing of the server. Rejected: the 5
  minutes of `harness-usage`, which is what the panels have today and which keeps loading the server for a tab
  nobody looks at.
* **The check of unit 0029 stays as it is, and its tests of the dashboard go.** The script `check-copy.mjs` of unit
  0029 reads panels 40 to 42 from the file of `harness-usage` in a checkout, and tests in the suite run it against
  the tree. The unit is frozen, so the script is not changed, and after this unit it finds no such panels in the
  tree. It did its work, which the record of unit 0029 holds, and still runs against a checkout from before this
  unit. The tests that run its `panels` mode against the tree are removed, those of its arguments and of its
  `scenario` mode stay, and an amendment in the record of unit 0029 says that the script reads the dashboard of a
  checkout from before unit 0031. Rejected: a copy of the script in this unit that reads the new file, which nothing
  would use.
* **No migration and nothing on a device.** The unit changes two dashboards and the README. On the server it is put
  to use by copying the dashboards, as the README's "Updating the server stack" has it. Grafana then shows the new
  dashboard and the shorter `harness-usage` within a minute.
* **No feature flag.** The unit adds nothing to the agent, and nothing that requires AgentRite.
* **The harness checklist does not apply**: the unit adds and changes no harness source.

## Non-goals

* The queries, titles and descriptions of the four panels, and the sums of unit 0029
* The other panels of `harness-usage`, its refresh and its time range
* The dashboards `harness-runs` and `harness-units`
* A saved link to a single panel of `harness-usage` among the four, which no longer finds its panel

## Beyond the request

1. A link on each of the two dashboards to the other, which carries the time range and the selected device, harness
   and model. Cost: a link in each file and a test. Without it: the other dashboard is opened from Grafana's list,
   and the selection is made again.
2. The hourly or daily cost of the stored usage as a panel of its own on the new dashboard, so that the line of the
   actual cost can be read without the scenarios. Cost: one panel and its test. Without it: the actual cost is one
   line of panel 40 among those of the scenarios, as now.
