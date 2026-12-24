# Slow unit queries

## Approach

The label an event belongs to is stored in a new column `usage_event.label_key`, which triggers in Postgres keep. A
`BEFORE` row trigger on `usage_event` sets it on a stored or changed event, and an `AFTER` statement trigger on
`usage_label` sets it again on the events of the sessions the new labels name. The agent never writes the column, so
the flag of a device plays no part and no sync has a further step. The views of unit 0022 keep their names and columns
and read the stored label. The dashboard therefore changes in two queries alone, and the command in one.

The planner tried this in Postgres 17.12 with 256 MB of `shared_buffers` and 16 MB of `work_mem`, on made-up data of
the size the spec gives: 150,000 events, 3,780 labels, 2,687,832 scenario rows, 1.2 GB. That machine ran the old
queries some 3 to 4 times faster than the server does. All results were equal before and after.

| Query | Before | After |
|---|---|---|
| Command, since 2026-12-01 | 12 to 14 s | 1.2 to 1.4 s |
| Command, since the day before the newest event | 7.3 s | 0.1 s |
| Panel 1, list price and scenario | 0.9 s, 0.9 s | 0.1 s, 0.35 s |
| Panels 2 and 3, either price | 0.6 to 1.4 s | 0.02 s and less |
| Panel 4, list price and scenario | 0.15 s, 0.15 s | 0.05 s, 0.18 s |
| Selector of the unit | 0.8 s | 0.15 s |

The migration took 3 seconds there, and a batch of 500 events 13 ms with the triggers against 7 ms without.

### The attribution in Postgres

Everything below is in `01-schema.sql` and, with the same text, in migration 007.

* `usage_event_label(harness, session, device, home, project, ts)`, an SQL function, `STABLE`, that returns the
  `label_key`. Its body is the subquery of unit 0022's view, with the same `WHERE` and the same `ORDER BY`. It is the
  one place that holds the rule
* `usage_event_attribute`, a trigger `BEFORE INSERT OR UPDATE OF harness, session_id, device, home, project, ts` for
  each row of `usage_event`, which sets `NEW.label_key` by the function
* `usage_label_attribute`, a trigger `AFTER INSERT` for each statement on `usage_label`, `REFERENCING NEW TABLE`, which
  updates the events of the inserted harnesses and sessions whose `label_key` `IS DISTINCT FROM` what the function
  gives. It leaves `synced_at` as it is
* `usage_event_lock` and `usage_label_lock`, triggers `BEFORE INSERT OR UPDATE` on `usage_event` and `BEFORE INSERT` on
  `usage_label`, for each statement. Both take one `pg_advisory_xact_lock` of a constant key. Without it an event and
  its label that are stored at the same time do not see each other, and the event stays unattributed. The lock has to
  come before any row is locked: a lock per session, taken in the row triggers, can end in a deadlock. Every batch of
  the sink is a transaction of its own, so a device waits for one batch at most
* The trigger functions are `VOLATILE`, the default, so that their queries see what was committed while they waited
* The index `usage_event_label_idx` on `usage_event (label_key)`
* The view `usage_scenario_name`, with one column `name`: the names of the stored scenarios, by a recursive query that
  takes the next `min(scenario)` above the last from the index `usage_scenario_scenario_idx`. `SELECT DISTINCT` reads
  2.7 million entries for these 18 names
* `usage_attributed` joins `usage_event` to `usage_label` on `label_key` with a `LEFT JOIN`. `unit_key` is computed in a
  subquery over `usage_label` alone, from the last segment of the label's project, which is that of the event. Postgres
  then finds the labels of a unit first and its events by the index
* `usage_attributed_price` stays as it is, but takes the scenarios from `usage_scenario_name`

### The query of the command

`unitsSince` selects the same columns and rows in three steps, so that prices are read for the chosen units alone and
summed under a number and not under eight texts:

```sql
WITH usage AS MATERIALIZED (
  SELECT unit_key, project, unit, variant, unit_role, harness, session_id, message_id, model, ts, tokens, cost_usd
  FROM usage_attributed
  WHERE unit_key IN (SELECT unit_key FROM usage_attributed WHERE unit_key IS NOT NULL AND ts >= $1)
), entry AS MATERIALIZED (
  SELECT row_number() OVER () AS id, unit_key, project, unit, variant, unit_role, harness, session_id, model,
         sum(tokens) AS tokens, sum(cost_usd) AS cost_usd, count(*) AS events, count(cost_usd) AS priced,
         min(ts) AS started
  FROM usage
  GROUP BY unit_key, project, unit, variant, unit_role, harness, session_id, model
), priced AS (
  SELECT entry.id, scenario.scenario, sum(scenario.cost_usd) AS cost_usd, count(*) AS events
  FROM usage
  JOIN entry ON entry.unit_key = usage.unit_key AND entry.unit_role = usage.unit_role
    AND entry.harness = usage.harness AND entry.session_id = usage.session_id
    AND entry.model IS NOT DISTINCT FROM usage.model
  JOIN usage_scenario scenario ON scenario.harness = usage.harness AND scenario.session_id = usage.session_id
    AND scenario.message_id = usage.message_id
  WHERE scenario.priced_by <> 'none'
  GROUP BY entry.id, scenario.scenario
)
```

The rows are then those of `entry` with the price `list price` and `events - priced` as `events_without_price`, and, by
`UNION ALL`, `entry CROSS JOIN usage_scenario_name LEFT JOIN priced`, with the cost of `priced` and
`events - COALESCE(priced.events, 0)`. `unit_key = ANY (ARRAY(...))` in place of `IN` was tried, and is slower.

### The queries of the dashboard

* Panel 1 chooses the units first, in place of `HAVING bool_or($__timeFilter(ts))`. A `usage AS MATERIALIZED` holds the
  rows of `usage_attributed` with `unit_role IN ($role)` and with a `unit_key` in those that have a row with
  `$__timeFilter(ts) AND project IN ($project) AND unit_role IN ($role)`. A second step gives these rows once at the
  list price and, by `UNION ALL`, once per name of `usage_scenario_name` with a `LEFT JOIN` to `usage_scenario`, as
  `usage_attributed_price` does. The panel keeps `price = ${cost:sqlstring}`, its columns, its grouping and its order.
  Joining `usage` to `usage_attributed_price` instead was tried, and took 0.45 s with a scenario against 0.35 s
* The selector of the cost reads `usage_scenario_name` in place of `SELECT DISTINCT scenario FROM usage_scenario`
* Panels 2, 3 and 4 and the selectors of the project, the role and the unit keep their text. The views make them fast

### The tests

SQLite, which stands in for Postgres in the tests today, has no such triggers and no two connections. The tests of SQL
therefore move to a real Postgres 17: `embedded-postgres`, an npm package that holds the binaries for Linux and macOS,
pinned as a `devDependency` of `agent/`. It needs no Docker and no network at run time, starts in 0.3 seconds, and was
run by the planner in the sandbox. All versions of the package are named beta. A device does not need its 60 MB, so the
README's install steps become `npm ci --omit=dev`. Rejected: `@electric-sql/pglite`, which has one connection, while
requirement 7 is about two.

The reference that requirement 11 compares with is unit 0022's own SQL, read from migration 006, which stays as it is.
The test creates the two views of that file under other names, beside the new ones.

## Files

- `agent/package.json`, `agent/package-lock.json`: `embedded-postgres` as an exact `devDependency`
- `agent/test/postgres.js`: new, the throwaway Postgres of the tests
- `agent/test/helpers.js`: loses `attributionDatabase`, `sinkDatabase`, `sqliteQuery`, `SCHEMA_SQL` and what only they
  use
- `agent/test/fixtures/sqlite-postgres.js`: removed
- `agent/test/attribution.test.js`, `dashboards.test.js`, `sink-units.test.js`, `units-contract.test.js`,
  `units-e2e.test.js`: on the throwaway Postgres
- `agent/test/stored-attribution.test.js`: new, the triggers, the migration and two syncs at the same time
- `agent/test/schema-parity.test.js`, `agent/test/doctor.test.js`: what the schema adds
- `agent/test/server-stack.test.js`: new, the memory settings
- `server/postgres/init/01-schema.sql`, `server/postgres/migrations/007-store-attribution.sql`: the attribution
- `agent/src/sink-postgres.js`: `unitsSince`, `missingTables`, `schemaGaps`
- `agent/src/doctor.js`: `checkPostgresSchema`
- `server/grafana/dashboards/harness-units.json`: panel 1 and the selector of the cost, edited in place
- `server/docker-compose.yml`, `server/.env.example`: the memory settings
- `changes/0027-slow-unit-queries/check-copy.mjs`: new, the check against a copy
- `README.md`: the documentation

## Tasks

### The tests on a real Postgres

- [x] Add `embedded-postgres` `17.12.0-beta.19` to `agent/` with `npm install --save-dev --save-exact`, and check that
  the lock file holds the binaries of every platform and that `npm ci --omit=dev` installs none of them (R11)
- [x] Write `agent/test/postgres.js`. It starts one Postgres per test file, on `127.0.0.1` and a free port, with its
  data and socket in a temporary directory, and gives new databases made from `01-schema.sql`, each with its DSN. It
  stops the server and removes the directory after the file, also when a test fails (R11)
- [x] Move the five test files named above to it, and remove the SQLite stand-ins. Every assertion on behavior stays,
  and only the forms change that `pg` gives a number or a time in. `units-e2e.test.js` runs the CLI with the DSN of the
  database and without a preload. `npm test` passes with the schema unchanged (R4, R11)

### The failing tests

- [x] In `stored-attribution.test.js`, write a set of events and labels, made without chance, with: several labels in a
  session, two labels of one time, an event at the time of a label, after the last one and before the first, two
  projects, two homes and two devices in one session, an event without a home and one without a project, a variant, and
  a session without labels. With the views of migration 006 beside the new ones, test through `PostgresSink` that
  `usage_attributed` and `usage_attributed_price` equal them, row for row, with a scenario that prices part of the
  events (R3, R11)
- [x] Test every order of arrival of one event and three labels, each in a statement of its own, against the same
  reference after each statement. Include an event that is stored again with another time, project or home, and
  `upsertHomes` on an event whose label is stored (R4, R5, R11)
- [x] Test that an event of a session with stored labels is attributed when a `sync` with `features.units` as `false`
  ships it (R6, R11)
- [x] Test two connections at the same time. One holds a transaction open after storing an event while the other stores
  its label, then the reverse: the second waits, and both orders attribute the event. Then two sinks of two devices
  ship several batches of events and labels in parallel, and the rows of `usage_attributed` equal those of the same
  batches shipped one after the other (R7, R11)
- [x] Test the migration on a database in the form before it: from `01-schema.sql`, drop the views, the triggers, the
  functions, the index and the column of this unit, and apply migration 006 again. With events, labels and scenarios
  stored, apply 007 twice. After each run the attribution equals that of the old views, and every stored column of the
  four tables is unchanged. The columns, the indexes, the triggers, the functions and the `pg_get_viewdef` of the views
  equal those of a fresh database (R8, R11)
- [x] In `units-contract.test.js`, test that the document from `unitsSince` equals the one built from unit 0022's query
  over the reference views, on the set above, with an event without a model (R3)
- [x] In `dashboards.test.js`, run the SQL of every selector and panel of `harness-units`, with the macros and variables
  replaced, for the list price and a scenario, for all roles and one. Panel 1 equals its old query, kept in the test,
  over the reference views. Change the assertion on `HAVING bool_or` to the choice of the units before the price (R3)
- [x] In `schema-parity.test.js`, expect `label_key` as a column of `usage_event` that the sink does not write, add
  migration 007 to the migrations whose columns the schema holds, and compare the text of the three views, the functions
  and the triggers of the schema with 007 in place of 006 (R8)
- [x] In `sink-units.test.js` and `doctor.test.js`, test that a database without the migration fails the check of the
  schema and names the column, the view, the triggers, the function and the index. In a real database without 007,
  `doctor --only "postgres schema"` fails, and after 007 it passes (R9)
- [x] In `server-stack.test.js`, run the `command` of the service `postgres` through `sh`, whose `${NAME:+...}` is that
  of Compose: with both variables unset or empty it is `postgres` alone, with one it holds that setting, with both it
  holds both. `.env.example` holds 256 MB and 16 MB (R12)

### The attribution

- [x] Add the column, the index, the functions, the triggers and the view of the scenarios to `01-schema.sql`, and
  change the two views, as the approach says. Correct the comments there that say the label is stored nowhere (R4, R5,
  R6, R7, R8)
- [x] Write `007-store-attribution.sql`, in one transaction that first locks `usage_label` and `usage_event`. It adds
  the
  same with `IF NOT EXISTS` and `OR REPLACE`, then sets `label_key` on every event where it differs from what the
  function gives, and after the transaction runs `ANALYZE usage_event`. It drops nothing (R8)
- [x] Give 007 the header of the earlier migrations: what it is, that it goes before the dashboard and the devices, that
  it can be run again, that a run that fails, as on a deadlock with a sync, leaves nothing changed and is run again, and
  that 006 applied after it needs 007 once more. Under how it is applied, name first the new dump on the server and its
  pull to a client (R8, R10)
- [x] Let `missingTables` expect `usage_scenario_name`, and `schemaGaps` the column `usage_event.label_key` and, as
  `missingAttribution`, the function, the enabled triggers and the index by their names. `checkPostgresSchema` names
  them with the rest. `COLUMNS` stays as it is, since the agent does not write the column (R9)
- [x] Rewrite `unitsSince` as the approach gives it. `units-contract.js` and the document stay as they are (R1, R3)
- [x] Change panel 1 and the selector of the cost in `harness-units.json`, by hand and in place (R2, R3)

### The memory settings

- [x] Give the service `postgres` a `command` that adds `-c shared_buffers=...` and `-c work_mem=...` only when
  `POSTGRES_SHARED_BUFFERS` and `POSTGRES_WORK_MEM` are set, with Compose's `${NAME:+...}` and no default value (R12)
- [x] Add both to `.env.example`, as `256MB` and `16MB`, with a comment that they are an example for a server of 4 GB
  that runs other services too, and that without them Postgres's own defaults hold (R12)

### The check against a copy

- [x] Write `check-copy.mjs`. It takes a DSN of a copy, the root of a checkout and an output directory. From that
  checkout it runs `harness-usage units` through the CLI, with a temporary configuration that has `features.units` as
  `true` and a statement timeout of 10 minutes, once since 2026-12-01 and once since the day before the newest event.
  It then runs each selector and panel of `harness-units.json` alone, for the list price and one scenario, over the 7
  days that end at the newest event, with all projects and roles and one unit, the same in both runs. It writes each
  result to a file and prints each time. It refuses a DSN whose host is not `localhost` or `127.0.0.1`, so that it
  cannot run against the live server (R1, R2, R3, R11)
- [x] Give its use in its header: restore a dump into a throwaway Postgres 17 with the values of the example, run
  `ANALYZE`, run the script with a worktree of the default branch, apply 007, run it with the unit's checkout into a
  second directory, and compare the two with `diff -r` (R1, R2, R3, R11)

### The documentation

- [x] In the README's "How usage is divided" and "Data model", and in its description of the dashboard where that is
  needed, say that the label of each event is stored in `usage_event.label_key`, that triggers keep it when an event or
  a label is stored, and that it can be worked out again at any time by applying migration 007 again, which is also what
  a label that was changed or deleted by hand needs (R10)
- [x] In "Server stack", describe migration 007 and give its steps in this order: a new dump on the server with
  `systemctl --user start harness-db-backup`, its pull to a client with `harness-usage pull-backup`, the copy of
  `server/postgres/` and `docker-compose.yml` to the server, the migration, the dashboards, and then the devices. Say
  that a device with the older version keeps shipping against the new schema, and that one with the new version ships
  but
  fails `doctor` and `units` without it (R10)
- [x] In "Restore", say that a dump made before migration 007 is restored into an emptied database, with the `dropdb`
  and `createdb` commands in the container, and not over the new one: `--clean` cannot drop a table that a view the dump
  does not know reads. "Updating the server stack" names what is copied beside `grafana/` (R10)
- [x] Describe the two memory settings with all that requirement 12 lists. Say that `docker compose up -d` puts a change
  to use, since it makes the container again and with that restarts Postgres, and that `docker compose restart` does not
  read `.env` again (R12)
- [x] In "`doctor` checks", add what the check of the schema now covers (R9)
- [x] Where a device installs or updates, change `npm ci` to `npm ci --omit=dev`. Where the README says that the suite
  has no dependency, say that it needs `npm ci`, starts a Postgres of its own and does not run as root (R11)

### The review of `e5804d7`

- [x] Move the arguments and the filling of a query of `check-copy.mjs` into `check-copy-query.mjs`, unchanged, so that
  they can be tested (C1)
- [x] Write the failing tests: `agent/test/check-copy.test.js` for the filling, the day before the copy, the launcher
  and
  the cleanup, and in `stored-attribution.test.js` the form of `usage_run` (S2, S3, C1, C6)
- [x] Fill a query in one pass with literal values, take the date of the copy as an argument, time the launcher of the
  checkout, and remove the scratch directory also when the connection fails (S2, C1, C6)
- [x] Add `label_key` in `01-schema.sql` after the views, so that `usage_run` does not depend on it (S3)
- [x] In the migration test, leave out `label_key` of `usage_event` alone and store a read (P1)
- [x] Stop `psql` at the first error where migration 007 is applied, correct the README on what Postgres adds, and bring
  the lines of this unit within 120 characters (C2, C3, C4, C5)
- [ ] Run `check-copy.mjs` on made-up data again and record every time (P2)

## Verification

- [x] `npm test` in `agent/` passes, also with `HOME` set to an empty directory, and leaves no process and no temporary
  directory behind. `npm run check-changes` passes
- [x] At the commit of the failing tests, only the tests of new or changed behavior fail
- [ ] On a throwaway Postgres 17 with 256 MB and 16 MB, made-up data of the amounts in the approach, and
  `check-copy.mjs`: the results are equal before and after, and no time is above that of the approach by more than half.
  Record the times (R1, R2, R3)
- [ ] The same on a copy of the server's database, on the server or a machine no faster, within the bounds of
  requirements 1 and 2. Where no copy is at hand, as in the sandbox, record that in `record.md`, and the check is the
  human's. A time over its bound or a result that differs is a defect of this unit and not of the bound (R1, R2, R3,
  R11)
- [ ] `docker compose config` in `server/` shows the `command` with and without the two variables, and
  `SHOW shared_buffers` and `SHOW work_mem` give the values in a throwaway container. Where Docker is not available,
  record that, and the check is the human's (R12)
- [x] Nothing is applied to the server or the live installation

## Commit Points

- [x] `bugfix-0027 Write the plan`: this plan and its log entry
- [x] `bugfix-0027 Run the tests of SQL on a real Postgres`: the dependency, the helper, the five test files and the
  README's lines on `npm ci`. All tests pass
- [x] `bugfix-0027 Test the stored attribution and the memory settings`: the failing tests
- [x] `bugfix-0027 Store the label of each event`: the schema, the migration, the sink, `doctor` and the dashboard
- [x] `bugfix-0027 Let the site set the memory of Postgres`: the compose file and the example
- [x] `bugfix-0027 Add the check against a copy`: `check-copy.mjs`
- [x] `bugfix-0027 Document the stored attribution`: `README.md`
