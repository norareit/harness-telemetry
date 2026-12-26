# Faster counterfactual panels

## Approach

A new table `usage_scenario_hour` holds the sums. Triggers on `usage_scenario` and `usage_event` add and subtract what a
statement changed, within that statement. Migration 008 makes the table and the triggers and fills the table. The three
panels read it. Nothing in `agent/src/` changes.

The planner tried this in Postgres 17.12 with 256 MB of `shared_buffers` and 16 MB of `work_mem`, on made-up data above
the size of the server's: 169,638 events, some 3 million scenario rows, 154,489 sums. That machine is several times
faster than the server. The rows, columns and types of the panels were equal before and after, for the selections of
requirement 3, a range within one hour and one whose ends fall on the hour.

| What | Before | After |
|---|---|---|
| Panel 40, 30 days | 0.66 s | 0.04 s |
| Panel 40, 24 hours | 0.04 s | 0.004 s |
| Panel 41 | 0.06 s | 0.007 s |
| Panel 42 | 0.64 s | 0.02 s |
| A new scenario for all events, 340 batches | 3.6 s, slowest 24 ms | 5.3 s, slowest 35 ms |

The migration took 6 seconds there. Rejected: working out again every hour that a statement touches. A new scenario took
38 s that way with the events in order of time, and had not ended after a minute and a half in the order of their keys.
The agent ships scenario rows in no stated order.

### The sums

Everything below is in `01-schema.sql`, after the attribution of unit 0027, and with the same text in migration 008.

* The table has the columns `hour`, `device`, `harness`, `model`, `project`, `billing`, `scenario`, `cache_model`,
  `responses bigint`, `tokens numeric`, `actual_cost_usd numeric` and `scenario_cost_usd numeric`. All are `NOT NULL`
  but `model` and `project`, which are stored as the event has them. `tokens` is input, output and reasoning, as panel
  41 sums them
* An index `usage_scenario_hour_idx` on `(hour, scenario)`, not unique and not over the whole key, since a long project,
  model and device do not fit one entry together. The lock lets one writer at a time add to the sums, which keeps one
  row for each key
* `hour` is `date_trunc('hour', ts, 'UTC')`, with the zone given: without it the hour would follow the time zone of the
  session
* `usage_scenario_hour_part(sign integer, event usage_event, scenario usage_scenario)`, an SQL function, `STABLE`,
  `RETURNS SETOF usage_scenario_hour`: what one event and one scenario row count, times `sign`, and no row where
  `priced_by` is `none`. It is the one place that says what is counted. Postgres inlines it
* `usage_scenario_hour_add(parts usage_scenario_hour[])`, an SQL function. It sums the parts by the eight columns of the
  key, leaves out those whose four sums are all 0, and applies the rest with one `MERGE`: a sum whose `responses` become
  0 is deleted, another is updated, and a missing one is inserted. `model` and `project` are compared with
  `IS NOT DISTINCT FROM`
* `usage_scenario_hour_of_scenarios()`, a trigger function for each statement on `usage_scenario`, in three triggers,
  `AFTER INSERT`, `AFTER UPDATE` and `AFTER DELETE`, with the transition tables `added` and `removed`. It joins the rows
  added to `usage_event` with sign 1 and the rows removed with sign -1, groups each before it makes an array of them, so
  that a large statement by hand does not hold a row per pair in memory, and gives both to `usage_scenario_hour_add` in
  one call
* `usage_scenario_hour_of_events()`, a trigger function for each statement `AFTER UPDATE` on `usage_event`, with the
  transition table `removed`. It joins each old row to the event that is stored at its key once the statement has ended,
  and to `usage_scenario`, only for events where one of `ts`, `device`, `model`, `project`, `billing`, `cost_usd`,
  `input_tokens`, `output_tokens` and `reasoning_tokens` `IS DISTINCT FROM` what it was, and counts the old event with
  -1 and the stored one with 1. That event is the changed one, or another where the statement gave the changed one a new
  key and stored an event at the old one. The columns are compared in the query, since a trigger with transition tables
  takes no list of columns. An event that is only inserted has no scenario rows
* The rows of a transition table are cast, as `removed::usage_event`, to be passed to `usage_scenario_hour_part`
* `usage_event_delete_scenarios()`, a trigger `BEFORE DELETE` for each row of `usage_event`, deletes the event's
  scenario rows. The cascade of the foreign key does so only when the event is gone, and what its rows counted in can
  then no longer be read
* `usage_scenario_hour_truncate()`, a trigger `AFTER TRUNCATE` for each statement on `usage_scenario`, truncates the
  sums. A `TRUNCATE usage_event CASCADE` fires it too

### Writes at the same time

* Every statement that writes either table takes the lock of unit 0027 before it touches a row: two new triggers for
  each statement, `usage_scenario_lock`, `BEFORE INSERT OR UPDATE OR DELETE` on `usage_scenario`, and
  `usage_event_delete_lock`, `BEFORE DELETE` on `usage_event`, call the existing `usage_attribution_lock()`.
  `usage_event_lock` has the inserts and updates already. Without it, an event that changes while its scenario row is
  stored leaves the row counted under the old event. A batch of the sink is a transaction of its own, so a device waits
  for one batch at most
* The trigger functions are `VOLATILE`, the default, so that they see what was committed while the statement waited
* Two kinds of statement cannot be kept right and are refused with an error that says what to do instead, so that
  nothing of them is stored. No version of the agent sends either. One is a single statement that changes or deletes
  events and also writes scenario rows, by a `WITH`: its triggers would each see the other table as it is at the end.
  The other is a write in a transaction at `REPEATABLE READ` or `SERIALIZABLE`, whose triggers would not see what was
  committed while it waited
* `usage_scenario_hour_guard()` does this, in triggers for each statement, `BEFORE` and `AFTER`, on `UPDATE OR DELETE`
  of `usage_event` and on `INSERT OR UPDATE OR DELETE` of `usage_scenario`. Before, it checks `transaction_isolation`,
  raises when the setting `usage.writing` names the other table, and sets it to its own with `set_config(..., true)`.
  After, it empties it. It returns at once when `pg_trigger_depth() > 1`, as for the scenario rows that the delete of an
  event deletes

### The migration

`008-store-scenario-sums.sql`, in one transaction: `LOCK TABLE usage_scenario, usage_event IN SHARE ROW EXCLUSIVE MODE`,
in that order, the definitions with `IF NOT EXISTS` and `OR REPLACE`, `TRUNCATE usage_scenario_hour`, and the fill from
the join by `usage_scenario_hour_part`. After the transaction, `ANALYZE usage_scenario_hour`. The lock keeps every write
out. A first run lets the dashboards read. A later one empties the sums, and the panels that read them wait until it
commits. A sync that waits longer than its statement timeout fails and ships again with its
next run.

### The panels

* Panel 40, query B, works out two bounds in a `WITH bounds AS NOT MATERIALIZED`, so that Postgres plans with their
  values: `first_whole`, the first whole hour at or after the start, as
  `date_trunc('hour', $__timeFrom()::timestamptz + interval '1 hour' - interval '1 microsecond', 'UTC')`, and
  `after_whole`, `date_trunc('hour', $__timeTo()::timestamptz, 'UTC')`
* It then adds by `UNION ALL` the sums with `hour >= first_whole AND hour < after_whole`, and the join of the rows for
  events of two separate arms, each with `$__timeFilter(ts)`: `ts < first_whole`, and
  `ts >= GREATEST(first_whole, after_whole)`. For a range within one hour the first arm is the whole range and the
  others are empty. One condition with `OR` would read the index over the whole range
* Each of the two arms reads the scenario rows of an event by a `LATERAL` subquery with `OFFSET 0`, so that the planner
  cannot turn it into a read of the whole table
* Its outer select keeps the expressions of `time` and `metric`, `GROUP BY 1, 2` and `ORDER BY 1`. Query A does not
  change
* Panel 41 selects from the sums with `billing = 'local'`. `sum(responses)` is cast to `bigint`, the type that
  `count(*)` gives
* Panel 42 changes only its inner query, which selects from the sums. `DISTINCT ON`, the outer columns and the order
  stay
* The filters stay as they are, on the columns of the sums: `device IN ($device)`, `harness IN ($harness)` and
  `COALESCE(model, '(unknown)') IN ($model)`

### The check against a copy

`check-copy.mjs` in the unit's directory, like that of unit 0027, whose files are frozen and stay as they are. Two
modes:

* `panels <DSN> <root of a checkout> <output directory>`: every query of panels 40 to 42 of that checkout, for the five
  selections of requirement 3. Each runs twice and the second time is printed. For the comparison each is run once more
  with an order that leaves no tie open, by text put after its last `ORDER BY`: `, 2` for panel 40,
  `, scenario, cache_model, device` for panel 41 and `, scenario, cache_model, actual_cost_usd` for panel 42. Those rows
  are written with the names and types of the columns, so that `diff -r` compares two checkouts. For each new query it
  prints how many rows of `usage_event` and `usage_scenario` its plan read, and how many the cut hours hold
* `scenario <DSN> <root of a checkout>`: one new scenario for every stored event through `PostgresSink.upsertScenarios`
  of that checkout, in its own batches and with its default timeout, in the order of the keys. It prints the total and
  the slowest batch, checks the sums against the join where the table exists, and deletes the scenario again

## Files

- `server/postgres/init/01-schema.sql`: the table, the functions and the triggers
- `server/postgres/migrations/008-store-scenario-sums.sql`: new, the same and the fill
- `server/grafana/dashboards/harness-usage.json`: query B of panel 40, and panels 41 and 42, edited in place
- `agent/test/reference.js`: `beforeMigration008`, called by `beforeMigration007` first
- `agent/test/scenario-sums.test.js`: new, the triggers, syncs at the same time and the migration
- `agent/test/stored-attribution.test.js`: the form that migration 007 is compared with
- `agent/test/schema-parity.test.js`: the text of the schema and of migration 008
- `agent/test/dashboards.test.js`: the three panels
- `agent/test/check-copy-sums.test.js`: new, the script of this unit
- `changes/0029-faster-counterfactual-panels/check-copy.mjs`, `check-copy-query.mjs`: new, the check against a copy
- `README.md`: the documentation

## Tasks

### The failing tests

- [x] First, move `waits` and `form` from `stored-attribution.test.js` to `postgres.js`, since `scenario-sums.test.js`
  needs both (R14)
- [x] In `reference.js`, write `beforeMigration008(db)`, which drops the triggers, functions and table of this unit with
  `IF EXISTS`, and call it first in `beforeMigration007`, whose `DROP FUNCTION usage_attribution_lock() ... CASCADE`
  would otherwise take two triggers of this unit along. In `stored-attribution.test.js`, compare the form after 007 with
  that of a fresh database after `beforeMigration008` (R9, R14)
- [x] In `scenario-sums.test.js`, write `assertSumsEqualJoin(db)`. It compares every row of `usage_scenario_hour` with a
  join and grouping written out in the test, without the functions of the schema, and is called after each statement
  below. The set of events has two devices, two harnesses, a `NULL` model, a `NULL` project, each `billing`, two events
  in one hour and one at an exact hour, with scenario rows of two cache models and some with `priced_by` as `none` (R5,
  R14)
- [x] Through `PostgresSink`, test new events with their scenario rows, both upserted again unchanged, an event upserted
  with another device, model, project, billing, cost, tokens and time, each on its own, a scenario row upserted with
  another cost, cache model and `priced_by`, to `none` and back, and a scenario added later for all events (R5, R6, R14)
- [x] By statements entered by hand, test the `DELETE` of the README's "Changing the dashboard models", the delete of
  one event and of several, a scenario that is renamed, a project that is renamed on many events, a label that
  attributes events, and `TRUNCATE usage_event CASCADE`. After the last rows of a sum are gone, its row is gone (R5, R6,
  R14)
- [x] Test that a `WITH` that deletes scenario rows and their events in one statement, one that updates both, and an
  update at `REPEATABLE READ` are refused with an error that names the reason, leave the sums equal to the join, and
  that the next statement of the same connection succeeds. A `WITH` that inserts an event and its scenario row is stored
  (R5, R6, R14)
- [x] Test two connections: one changes the model of an event in an open transaction while the other stores a scenario
  row for it, then the reverse. The second waits, and the sums equal the join. Two sinks that ship several batches of
  two devices in parallel leave the same rows of `usage_scenario_hour` as one after the other (R7, R14)
- [x] Test the migration on a database taken back by `beforeMigration008`, with events, scenario rows, reads and labels
  stored: after each of two runs the sums equal the join, every stored column of the four tables is unchanged, and the
  columns, indexes, triggers and functions equal those of a fresh database. After the triggers are disabled, a row is
  changed and they are enabled again, a further run repairs the sums (R9, R14)
- [x] Test a sync during the migration: a connection holds the migration's lock in an open transaction, a batch of
  scenario rows and a batch of events wait, and after the migration has committed on that connection the sums equal the
  join (R10, R14)
- [x] Test that no function or trigger this unit adds names a `rate_` column, and that costs and `priced_at` are
  unchanged after the statements above that do not set them (R11)
- [x] In `schema-parity.test.js`, compare the text of the table, its index, the functions and the triggers of this unit
  in the schema with migration 008 (R9)
- [x] In `dashboards.test.js`, keep the three old queries, and compare the rows, the columns and their types with those
  of the dashboard's queries. Use the five selections of requirement 3, with usage on 2026-10-25 for the change of the
  clock, and also a range within one hour, one whose ends fall on the hour, an event exactly at each end, and a session
  in the time zone `Asia/Kolkata`. Compare without regard to the order of tied rows. For panel 40 assert that the first
  bucket carries the start in whole seconds (R3, R4)
- [x] There too, assert with `EXPLAIN (ANALYZE, FORMAT JSON)` and `enable_seqscan` off that panels 41 and 42 read
  neither `usage_event` nor `usage_scenario`, and that panel 40 reads from `usage_event` as many rows as the cut hours
  hold. Assert that query A and every other panel equal what they were, by a hash of the dashboard without the three
  `rawSql` (R2, R12)

### The sums

- [x] Add the table, the index, the functions and the triggers to `01-schema.sql`, with a comment on why the delete of
  an event deletes its scenario rows first, why the lock comes before any row and why the guard refuses what it does
  (R5, R6, R7, R11)
- [x] Write `008-store-scenario-sums.sql` as the approach says, with the header of the earlier migrations: what it is,
  that it needs 007, that it goes on the server alone and before the dashboard, that it can be run again and is the
  repair of the sums, and that a run that fails leaves nothing changed. Under how it is applied, name first the new dump
  on the server and its pull to a client, by the commands of the header of 007 (R9, R10, R13)

### The panels

- [x] Change query B of panel 40 and the queries of panels 41 and 42 in `harness-usage.json`, by hand and in place. Keep
  a comment in panel 40 on why it filters on the time of the event and not on a day (R1, R2, R3, R4, R12)

### The check against a copy

- [x] Write `check-copy-query.mjs`, without side effects: the arguments, which refuse a DSN whose host is not
  `localhost` or `127.0.0.1` or that has a `host` parameter, the five selections from the newest event, and the filling
  of the macros and variables of `harness-usage` in one pass. It imports `quoted` from the module of unit 0027.
  `dashboards.test.js` fills with it, so write it with the failing tests (R3)
- [x] Write `check-copy.mjs` with the two modes of the approach. For selection 3 it takes the device, harness and model
  with the most priced scenario rows of `billing` `local` in the 30 days, and for selection 5 the last change of the
  clock in
  Europe/Brussels with usage on that day, and says so when the copy holds none (R1, R2, R3, R8)
- [x] Give its use in its header, with the commands of the script of unit 0027 for the copy, its memory settings and the
  worktree of the default branch: `panels` and `scenario` before, migration 008, both after, `diff -r`, 008 once more
  and `diff -r` again, and the check of requirement 10, which starts 008 while `scenario` runs in another shell and then
  compares the sums with the join (R1, R2, R3, R8, R9, R10)
- [x] In `check-copy-sums.test.js`, test the arguments, the refused hosts and the filling, and run both modes against a
  small throwaway database (R3, R8)

### The documentation

- [x] In the README's "Data model", say that `usage_scenario_hour` holds the sums per hour, what they are grouped by,
  that triggers keep them, and that they can be worked out again at any time by migration 008. Name the two kinds of
  statement that are refused, and what to do instead: two statements in one transaction, at the default isolation (R13)
- [x] In "Server stack", name migration 008 beside 007, and add a section "Migration 008: the sums of the scenarios"
  with its steps in this order: a new dump with `systemctl --user start harness-db-backup`, its pull with
  `harness-usage pull-backup`, the copy of `server/postgres` to the server, the migration with `ON_ERROR_STOP`, and the
  dashboards. Say that 007 comes before it, that no device is updated, and that the three panels show an error where the
  dashboard is copied first (R13)
- [x] In "Restore", say that a dump made before migration 008 is, like one from before 007, restored into an emptied
  database, and that 008 is applied after it (R13)
- [x] In "Changing the dashboard models", say that the sums follow the `DELETE` of a retired scenario by themselves
  (R13)

### The review of `e9d6ef7`

`S4` and `S6` are proposed for declining in `record.md` and have no task.

- [x] Failing tests for `S1`, `S2`, `S3`, `S5` and `C2`, and for `P2` and `P3` the tests corrected
- [x] `S1`: panel 40 reads the scenario rows of a cut hour by a `LATERAL` subquery with `OFFSET 0` per event, which the
  planner cannot turn into a read of the whole table
- [x] `S2`: in place of the unique index on the eight columns of the key, an index `usage_scenario_hour_idx` on
  `(hour, scenario)`, which always fits an entry. The lock keeps every writer of the sums one at a time, so that
  `usage_scenario_hour_add` keeps one row per key without the index
- [x] `S5`: `usage_scenario_hour_of_events` compares each old row with the event that is stored at its key once the
  statement has ended, and no longer with the new rows of the update
- [x] `S3`, `C2`, `C3`: in `check-copy.mjs`, selection 3 by the priced local scenario rows, a refusal of a scenario name
  that is taken, and no nesting of three loops
- [x] `C1`, `P1`, `C4`: split the long import, say that a later run of the migration holds up the panels, and have the
  steps of migration 007 copy the dashboards only after 008 where both are due
- [x] The suites and the check on made-up data again
- [x] `feature-0029 Test the review findings`, `feature-0029 Fix the review findings` and
  `feature-0029 Record the review findings`

### The review of `b4bcb58`

`S8` asks for another wording in `spec.md`, which is the specifier's, and has no task.

- [x] A failing test of the count of the rows a plan reads
- [x] `C5`: `check-copy-query.mjs` counts the rows that a plan reads, for `check-copy.mjs` and `dashboards.test.js`
- [x] `P1`, `P4`: make the sections above say what was built
- [x] `feature-0029 Test the count of the rows a plan reads`, `feature-0029 Count the rows of a plan in one place` and
  `feature-0029 Record the fixes of the second review`

## Verification

- [x] `npm test` in `agent/` passes, and leaves no process and no temporary directory behind. `npm run check-changes`
  passes (R14)
- [x] At the commit of the failing tests, only tests of new behavior fail, and the comparisons of the panels with their
  old queries pass there (R3)
- [x] `check-copy.mjs` on made-up data of the size of the copy: the results of `panels` are equal, `scenario` stays
  under 30 seconds for each statement, and the times are in the record (R1, R2, R3, R8)
- [x] The migration on that data while `scenario` runs, after which the sums equal the join (R10)
- [x] `check-copy.mjs` on a copy of the server's database, on the server or a machine no faster, with every time in the
  record. Where no copy is at hand, as in the sandbox, record that, and the check is the human's. A time over its bound
  or a result that differs is a defect of this unit and not of the bound (R1, R2, R3, R8, R10)
- [x] Nothing is applied to the server or the live installation

## Commit Points

- [x] `feature-0029 Write the plan`: this plan and its log entry
- [x] `feature-0029 Share the Postgres test helpers`: the move of `waits` and `form`, with the start of the work
- [x] `feature-0029 Test the sums of the scenarios`: the failing tests, with `check-copy-query.mjs`
- [x] `feature-0029 Store the sums of the scenarios`: the schema, the migration and the three panels
- [x] `feature-0029 Add the check against a copy`: `check-copy.mjs` and its test
- [x] `feature-0029 Document the sums of the scenarios`: `README.md`
