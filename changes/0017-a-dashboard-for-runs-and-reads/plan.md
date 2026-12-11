# 0017 A dashboard for runs and reads

## Approach

The four panels of 0012 (ids 44 to 47 of `harness-usage.json`) move to a new hand-formatted dashboard,
`server/grafana/dashboards/harness-runs.json`, with uid `harness-runs` and title `Harness Runs and Reads`. Grafana's
file provider already loads every file of that directory (`dashboards.yml` points at the mounted directory), so no
provisioning file changes.

**The model of a run (R4).** `usage_run` has no model. Its `first` subquery already picks the run's first call by
`ts, message_id`, so the view gains `first.model AS model` as its last column, and the dashboard reads it from there.
Writing that ordering a second time into the dashboard's queries was rejected, as a second copy of what "first call"
means. `CREATE OR REPLACE VIEW` accepts a column appended at the end, so migration `005-add-run-model.sql` replaces
the view in place, and `01-schema.sql` gets the same definition. `harness-usage reads` selects its columns by name and
is not affected. The migration goes on the server before the new dashboard is loaded, which the README states.

**Selectors (R2).** Two dashboard variables, both of `type: query` on the `harness-pg` datasource with `refresh: 1`:

- `combination`, labelled `Harness · model`, single value, no "All":
  `SELECT DISTINCT harness || ' · ' || COALESCE(model, '(unknown)') FROM usage_run ORDER BY 1`
- `project`, labelled `Project`, multi-value with "All", default All: the union of
  `regexp_replace(COALESCE(project, '(unknown)'), '^.*/', '')` over `usage_run` and over `usage_read`, ordered

Every panel filters with `harness || ' · ' || COALESCE(model, '(unknown)') = ${combination:sqlstring}`, the format
that quotes and escapes a single value, and with `regexp_replace(COALESCE(project, '(unknown)'), '^.*/', '') IN
($project)`, the expression the `harness-usage` dashboard uses for a project. In the `·` the file writes `·`, as
`harness-usage.json` does.

**The three charts (R3, R5).** Each keeps its 0012 query on `usage_run` with the week clamped to the range start,
with these changes: `metric` is `COALESCE(role, '(no role)')` alone, the two filters above replace the `$device` and
`$harness` ones, and `HAVING count(*) >= 3` drops a role's week with fewer than 3 runs. Each chart is full width
(`w: 24`, `h: 10`) with the legend as a table on the right (`placement: "right"`, `displayMode: "table"`, calcs
`lastNotNull`), so every role is listed with its name, and `color.mode` is `palette-classic-by-name`, so a role has the
same colour on all four charts. The description of each keeps the text of 0012 and adds that a week in which a role
has fewer than 3 runs is not drawn, and that the chart **Runs per week** below gives the runs behind each point.

**The fourth chart (R5).** `Runs per week`, id 4, the same week and `metric` expressions and filters, `count(*) AS
value`, no minimum, laid out as the three.

**Release markers (R6).** One dashboard annotation, `AgentRite releases`, on the `harness-pg` datasource, whose SQL
selects from a `VALUES` list of `(version, published)` pairs, the npm publication times of `npm view agentrite time`,
filtered by `$__timeFilter(published)`, returning `published AS time` and `version AS text`. Its `filter` is
`{ "exclude": false, "ids": [1, 2, 3] }`, so the markers show on the three charts. The label is the annotation's text,
which Grafana shows on the marker. The list at the time of planning, up to 9.2.0, the version installed here:

| Version | Published (UTC) |
|---|---|
| 1.0.0 | 2026-10-02T13:27:42Z |
| 6.0.0 | 2026-10-09T18:14:41Z |
| 7.0.0 | 2026-10-15T21:24:40Z |
| 7.1.0 | 2026-10-16T12:43:27Z |
| 7.2.0 | 2026-10-20T16:03:42Z |
| 7.3.0 | 2026-10-20T19:51:46Z |
| 8.0.0 | 2026-10-21T20:36:48Z |
| 8.1.0 | 2026-10-23T23:32:00Z |
| 8.2.0 | 2026-10-25T11:36:55Z |
| 8.3.0 | 2026-11-04T23:26:47Z |
| 8.4.0 | 2026-11-07T00:07:30Z |
| 8.5.0 | 2026-11-10T15:28:14Z |
| 9.0.0 | 2026-12-07T00:38:49Z |
| 9.1.0 | 2026-12-09T09:36:45Z |
| 9.2.0 | 2026-12-10T21:14:19Z |

**The table (R7).** `Files read most`, id 5, from `usage_read r JOIN usage_run u USING (harness, session_id, run)`,
so a read is filed under the combination of its run, filtered on `$__timeFilter(r.ts)`, on the combination of `u` and
on the project of `r`. Grouped by `r.path`: `count(*) AS reads`, `sum(r.tokens) AS tokens`, `count(DISTINCT
regexp_replace(COALESCE(r.project, '(unknown)'), '^.*/', '')) AS projects` and `round(sum(r.tokens)::numeric /
count(*)) AS tokens_per_read`, ordered by reads and tokens, 100 rows. No project column. The description keeps the text
of 0012 and says the figures are summed over the selected projects.

**The dashboard test.** `agent/test/dashboards.test.js` reads both JSON files, as `schema-parity.test.js` reads the
SQL, and checks their structure. It does not compare the release list with `package.json`, which the spec leaves out as
BTR2.

## Files

- `server/postgres/migrations/005-add-run-model.sql`: new, replaces `usage_run` with `model` appended
- `server/postgres/init/01-schema.sql`: the same view definition
- `agent/test/schema-parity.test.js`: the view test compares the fresh schema with migration 005 and checks `model`
- `agent/test/dashboards.test.js`: new, the structure of both dashboards
- `server/grafana/dashboards/harness-runs.json`: new dashboard
- `server/grafana/dashboards/harness-usage.json`: panels 44 to 47 removed, edited in place
- `AGENTS.md`: the rule on the release list
- `README.md`: the new dashboard, migration 005

## Tasks

- [ ] In `agent/test/schema-parity.test.js`, change the test of the `usage_run` view so that it compares the view of
  `01-schema.sql` with that of `005-add-run-model.sql`, and asserts that the fresh view's select list ends with
  `first.model AS model` (R4)
- [ ] Add `agent/test/dashboards.test.js` with these tests, each reading the files from `server/grafana/dashboards/`
  with `readFileSync` and `JSON.parse`:
    - `harness-usage.json` holds none of the titles of the four 0012 panels, and its panel ids are exactly 1, 2, 3, 4,
      50, 10, 13, 11, 20, 21, 22, 23, 12, 30, 40, 41, 42 and 43 (R1)
    - `harness-runs.json` has uid `harness-runs` and exactly the panels with ids 1 to 5, titled as in the Approach, the
      first four of type `timeseries` and the fifth `table` (R1, R5)
    - its variable `combination` is a query with `multi` and `includeAll` false, and `project` one with both true and a
      query that reads `usage_run` and `usage_read` (R2)
    - every target of every panel holds `${combination:sqlstring}` and `IN ($project)` (R2)
    - the targets of panels 1 to 4 group by `COALESCE(role, '(no role)')` as `metric` and hold no `harness ||` in the
      metric, and their legends have `placement: "right"` (R3, R5)
    - the targets of panels 1 to 3 hold `HAVING count(*) >= 3` and their descriptions name the minimum of 3 runs, and
      the target of panel 4 holds `count(*) AS value` and no `HAVING` (R5)
    - the dashboard has one annotation whose filter ids are 1, 2 and 3, and whose SQL holds a `VALUES` list in which
      every version is of the form `<major>.<minor>.<patch>` with a time of the form `YYYY-MM-DDTHH:MM:SSZ`, in
      ascending order of time (R6)
    - the target of panel 5 groups by path alone, selects `reads`, `tokens`, `projects` and `tokens_per_read`, and does
      not select `project` (R7)
- [ ] Run `npm test` in `agent/`, confirm that only the tests above fail, and commit them
- [ ] Write `server/postgres/migrations/005-add-run-model.sql` in the form of migration 003: a header with the
  context, that it goes on the server before the `harness-runs` dashboard is loaded, that it is safe to re-run and
  non-destructive, the command to apply it, then `BEGIN`, the `CREATE OR REPLACE VIEW usage_run` of 003 with
  `first.model AS model` after `totals.cost_usd`, `COMMIT`, and a verify query (R4)
- [ ] Give the view in `server/postgres/init/01-schema.sql` the same definition (R4)
- [ ] Remove panels 44 to 47 from `server/grafana/dashboards/harness-usage.json` by deleting their blocks and the comma
  after panel 43, without reserializing the file (R1)
- [ ] Write `server/grafana/dashboards/harness-runs.json` by hand in the format of `harness-usage.json`: the header
  fields of that file with uid `harness-runs`, title `Harness Runs and Reads`, tags `harness` and `agentrite`, a range
  of `now-90d` to `now`, the two variables, the annotation and the five panels of the Approach, stacked at `y` 0, 10,
  20, 30 and 40, the table `h: 12` (R1, R2, R3, R4, R5, R6, R7)
- [ ] Run `npm test` in `agent/` until it passes, and commit the schema and the dashboards
- [ ] In `AGENTS.md`, under "Specific to this project", add a section that states: a change that moves this project to
  a newer release of `agentrite` adds every release since the last one in the `AgentRite releases` annotation of
  `server/grafana/dashboards/harness-runs.json`, each with its version and its npm publication time from `npm view
  agentrite time` (R8)
- [ ] In `README.md`, in the `grafana/grafana:11.4.0` item of "Server stack", name both provisioned dashboards and
  describe `harness-runs`: the harness and model selector and the project selector, the three medians per role and
  week with the minimum of 3 runs, the runs per week, the AgentRite release markers at their npm publication dates,
  and the files read most summed over the selected projects. In the migrations item, add that `005-add-run-model.sql`
  (the model of a run's first call in `usage_run`) goes on the server before the `harness-runs` dashboard. In "Runs and
  reads", point to the `harness-runs` dashboard for the figures (R9)
- [ ] Run `npx agentrite wrap` on `AGENTS.md` and `README.md`, and commit them

## Verification

- [ ] `npm test` in `agent/` passes
- [ ] `node -e` with `JSON.parse` loads both dashboard files
- [ ] The release list of the annotation equals the output of `npm view agentrite time`, from 1.0.0 to the version in
  `node_modules/agentrite/package.json`, at second precision
- [ ] In a throwaway Postgres container (`postgres:17-alpine`), created from the `01-schema.sql` of the default
  branch: migration 005 applies twice without error, and the view then equals that of the new `01-schema.sql` in
  `pg_get_viewdef`. With a few synthetic events and reads of two runs of one combination in two projects and a role
  with 2 runs in a week, each panel's SQL, with the Grafana macros replaced by literal times, returns the expected rows:
  the role with 2 runs is absent from the three medians and present in the run counts, and a path read in both projects
  shows `projects` 2
- [ ] In a throwaway Grafana container (`grafana/grafana:11.4.0`) provisioned from `server/grafana/` and pointed at that
  Postgres, both dashboards load, the panels show no query error, every role is listed in the legends, and the release
  markers show on the three charts with their versions. Where Docker is not available, the implementer records that in
  `record.md`, and the check falls to the human's deployment
- [ ] Nothing is applied to the server's database or Grafana, and the live installation is not touched
- [ ] `npm run check-changes` passes

## Commit Points

- [ ] `feature-0017 Write the plan`: this plan and its log entry
- [ ] `feature-0017 Test the runs dashboard and the model of a run`: the two test files, failing
- [ ] `feature-0017 Move the run and read panels to a dashboard of their own`: migration 005, `01-schema.sql` and both
  dashboards
- [ ] `feature-0017 Document the runs dashboard and the release list`: `AGENTS.md` and `README.md`
