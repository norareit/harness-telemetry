# Totals and order in Harness Units

## Approach

Only the dashboard `harness-units.json`, its tests and the README change. The dashboard is edited in place, as
`AGENTS.md` asks, and never parsed and written back.

### The order and the column `started` (R1, R9)

Only the query of panel 2 changes. It gets `min(ts) AS started` directly after `model`, and ends in
`ORDER BY started, role, harness, model`. `WHERE` and `GROUP BY` stay. `started` gets no override, as the column of that
name in panel 3 has none, so both show in the same format. The query ran on the schema in an in-memory Postgres
(`@electric-sql/pglite`) and in the SQLite of the tests, and gave the order of R1 in both.

### The totals (R3, R4)

The `options` of each panel, `{}` today, become the footer of Grafana's table:

```json
"options": {
  "footer": {"show": true, "reducer": ["sum"], "countRows": false, "fields": ["tokens", "cost", "events without price"]}
},
```

- `fields` holds names of columns, and only those get a sum. An empty list would sum every column of numbers, also
  `sessions`, so each panel names its own:
    - panels 1, 2 and 3: `tokens`, `cost`, `events without price`
    - panel 4: `unit tokens`, `unit cost`, `unit events without price`, `unattributed tokens`, `unattributed cost`,
      `unattributed events without price`
- The footer formats a sum with the column's own unit, and writes `Total` in the first column, which holds text in
  all four
- `cellHeight` is not set, which leaves the rows at the default height

### The heights (R2, R5, R6)

Read from the source of `@grafana/ui` 11.4.0: a panel of height `h` is `38h - 8` pixels high. Its title, padding and
border take 50, and the table's header and footer 36 each. That leaves `38h - 130` for rows of 36 pixels:

| Panel | Rows needed | `h` before | `h` | Pixels for rows | Pixels needed | `y` |
| ----- | ----------- | ---------- | --- | --------------- | ------------- | --- |
| 1     | 8           | 10         | 11  | 288             | 288           | 0   |
| 2     | 14          | 8          | 17  | 516             | 504           | 11  |
| 3     | 14          | 10         | 17  | 516             | 504           | 28  |
| 4     | 6           | 8          | 10  | 250             | 216           | 45  |

`h` is the lowest that fits in each case: at 9, panel 4 would cut 4 pixels off its sixth row. Panel 1 fits exactly, so
the check in Grafana looks at it in particular.

## Files

- `agent/test/dashboards.test.js`: the tests of the order, the column, the totals and the heights
- `server/grafana/dashboards/harness-units.json`: the query and description of panel 2, and the `options` and
  `gridPos` of all four panels
- `README.md`: the paragraph on `harness-units` in the section on the server stack

## Tasks

The tests, all in `agent/test/dashboards.test.js` under the heading of `harness-units`:

- [x] Add a test that runs the query of panel 2 as the dashboard holds it, on `sinkDatabase(":memory:")` of
  `helpers.js`,
  with an `md5` function registered on that database and the three variables replaced: `${cost:sqlstring}` by
  `'list price'`, `${unit:sqlstring}` by the quoted md5 of the unit's `unit_key`, and `$role` by
  `SELECT DISTINCT role FROM usage_label`. The rows are inserted in an order that is neither that by time nor that by
  name, and hold: a role last by name that began first, with two events of which the later is inserted first; a role
  first by name that began last; and rows that began at one moment and differ in the role only, in the harness only and
  in the model only. The test asserts the role, harness, model and `started` of every row in order, and that the
  columns are `role`, `harness`, `model`, `started`, `tokens`, `cost`, `events without price` (R1, R8, R9)
- [x] Add a test that the description of panel 2 says that the rows are ordered by when their usage for the unit began,
  the oldest first, and that neither panel 2 nor panel 3 has an override for `started` (R1, R9)
- [x] Add a test that the footer of each of the four panels is shown, sums, counts no rows and names exactly the columns
  listed above, so neither `sessions` nor `started`, and that each named column is one of the panel's query
  (R3, R4, R8, R9)
- [x] Add a test that each panel has room for its rows, 8, 14, 14 and 6, by the formula above, with a comment that says
  where its numbers come from, that no panel sets `cellHeight`, and that the `gridPos` of the panels in the order 1, 2,
  3, 4 are as in the table above, each `y` being the end of the panel before (R2, R5, R6, R8)
- [x] Run `npm test` in `agent/`: the new tests fail, each for what the dashboard still lacks, and all others pass (R8)
- [x] After the review (S1, S2): the test of the query of panel 2 gets times with minutes and seconds, asserts the whole
  `started` of every row, and pins the `ORDER BY` the query ends in, since SQLite emits the tied rows in that order
  also without it (R1, R8, R9)

The dashboard, `server/grafana/dashboards/harness-units.json`:

- [x] Panel 2: the query as above, and its description extended with the order: by when the usage of a row for the unit
  began, the oldest first, and by role, harness and model where that is the same moment (R1, R9)
- [x] All four panels: the footer as above, with the columns of each (R3, R4)
- [x] All four panels: `h` and `y` of the table above, with `w` and `x` unchanged (R2, R5, R6)
- [x] Run `npm test` in `agent/`: every test passes (R8)

The documentation:

- [x] `README.md`, in the paragraph on `harness-units`: the table per role, harness and model is ordered by when each
  row's usage for the unit began, the oldest first, and shows that moment as `started`. Every table has the totals of
  its tokens, cost and events without price at its bottom, and none of the sessions. Beside the sentence on `no price`,
  which holds for the rows, say that the total then reads `$0`. Nothing that is there is removed (R7)

## Verification

- [x] `npm test` in `agent/` and `npm run check-changes` pass
- [x] `git diff` of the dashboard shows only the query and description of panel 2 and the `options` and `gridPos` of the
  four panels
- [x] The query of panel 2 runs on `server/postgres/init/01-schema.sql` in a throwaway Postgres, `postgres:17-alpine`,
  or
  where Docker is not available `@electric-sql/pglite` installed outside the repository, and gives the order of R1
- [x] In a throwaway Grafana, `grafana/grafana:11.4.0`, provisioned from `server/grafana/`, never the live installation:
  panels 2 and 3 show 14 rows and the total without scrolling, panel 1 shows 8 and panel 4 shows 6; the totals stay in
  view while a longer table scrolls, and have the format of their columns; `sessions` and `started` have none; a table
  without rows shows `No data`; a scenario without any price shows `no price` in the rows and `$0` in the total. Where
  Docker is not available, as in the sandbox, record that in `record.md`, and the check is the human's

## Commit Points

- [x] The tests, before the dashboard. The new ones fail here
- [x] The dashboard, with which every test passes
- [x] The README
