# Totals and order in Harness Units

## Context

The dashboard `harness-units` shows what a unit cost, per role, harness and model and per session. In use, three things
are missing. The table per role, harness and model is ordered by name, so it does not show how the work went, while the
table per session does. Both tables of the selected unit are too low for a unit of some size, so that they scroll: the
largest unit so far has 13 rows in the one and 12 in the other, of which they show 6 and 8. And no table has a total.

## Requirements

1. The table per role, harness and model of the selected unit is ordered by when each row's usage for the unit began,
   the oldest first. Rows that began at the same moment are ordered by role, harness and model. The description of the
   panel says that this is the order.
2. Both tables of the selected unit show 14 rows and their total without scrolling, at Grafana's default row height.
3. Each of the four tables that has rows has one with totals at its bottom, which stays in view while the others
   scroll. It holds the sum of every column of tokens, of cost and of events without price, in the format of the
   column. A table without rows shows `No data`, as before.
4. The column with the number of sessions has no total.
5. The table of the units and the table per project show no fewer rows without scrolling than before: 8 and 6.
6. No panel overlaps another, and their order is unchanged.
7. The README's description of the dashboard names the order, the column of requirement 9 and the totals.
8. Tests hold the order of requirement 1 and the column of requirement 9 on rows whose order by name differs from that
   by time, and the totals and the heights of every table.
9. The table per role, harness and model has a column `started`, after the model, with the moment requirement 1 orders
   by, in the format of that column in the table per session. It has no total. (was BTR1)

## Decisions

* **Supported usage**: someone who opens the dashboard in the Grafana version of the server stack, 11.4.0, with the data
  the agent ships.
* **The totals are the footer of Grafana's table and not a row of the query.** A row of the query would scroll out of
  view, and would move among the others when the reader sorts by a column.
* **No total of sessions.** A session that worked on several units counts in the row of each, so the sum would be more
  than the sessions there were.
* **Limitation: where a scenario has no price for any of the rows, the total of the cost reads `$0`.** The rows read
  `no price`, as requirement 12 of unit 0022 asks, and this is an exception to it for the total alone: Grafana's footer
  sums nothing to 0 and cannot show a text for it. The total of the events without price, beside it, says how many
  events the sum leaves out. The alternative is the row of the query that the decision above rejects.
* **The totals follow the selectors as the rows do.** Where the table of the units lists the selected unit, the totals
  of the unit's two tables equal its row there, but for a cost without any price, which is `$0` in the total and
  `no price` in the row. A unit without usage of the selected roles in the time range can be selected and is not listed.
  The totals of the table of the units are of all the listed units' usage, also outside the time range.
* **`started` is of the row, not of the session.** It is the first usage for the unit in that role, with that harness
  and that model. The column of that name in the table per session is the first usage of the session for the unit in any
  role, so for a session that worked in two roles the two tables can show different times.
* **14 rows**: one more than the largest unit so far. A higher table leaves more empty space under a small unit, and a
  unit with more rows scrolls.
* **No feature flag.** The unit changes a dashboard and adds nothing to the agent.

The order, the totals and the `$0` were seen in a throwaway Grafana 11.4.0 with a copy of the data of 2026-12-14. The
tables there were lower than requirement 2 asks and showed 12 rows, so the heights are still to be checked.

## Non-goals

* The dashboards `harness-usage` and `harness-runs`
* The output of `harness-usage units`

## Beyond the request

1. BTR1: taken, now R9
