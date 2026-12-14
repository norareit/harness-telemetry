# 0022 Tokens and cost per unit and role

## Approach

The agent records two new facts: the home each usage event was read from, as a field of the event, and the labels of the
traces, as records of their own beside events and reads. Which label an event belongs to is stored nowhere. A Postgres
view computes it, so a label that arrives late attributes usage already shipped (R7) and no event changes. The dashboard
and `harness-usage units` read the same view, so they cannot disagree.

### The home of an event (R5)

* `home` is a new field of the event after `role` in `FIELD_ORDER`, nullable, and not a derived field. Its value is the
  real path of the home directory: `realOrSame` of `homedir()` for the device's own input, also where
  `sources.<harness>.root` or `.db` points elsewhere, and of the `homes` directory for an extra home. `homes.js` gets
  one function for it, `homeOf(input)`, for an input of `inputsFor`. What `inputsFor` returns does not change
* Every source stamps `home` on the usage events it yields, its own and those of an extra home alike. `homeEvents` takes
  the input in place of the project and sets both, which covers Junie, Codex and Antigravity. An event without a stamp
  stays without a home and is unattributed, never taken for the user's own. `home` comes from the configuration and
  never from what a file says
* `ingestEvent` keeps the home of a stored event, also where it has none, as it keeps the project:
  `stored ? stored.home : raw.home`. Otherwise a sandbox that repeats the ids of a user's event would move that event
  into its own home, where its labels apply. Only the pass below, which reads the user's own home first, gives a stored
  event a home
* `sourceOf` in `archive.js` leaves out a field the kind names in `addedLater` while it is null, and `EVENT_KIND` names
  `home` there. Without it the hash of every event that stays without a home would change, and a `reprice` would append
  a line for it, which the README rules out

**The events stored before this unit.** The first sync with `units` enabled makes one more pass over the sources, in a
new module `event-homes.js`, after the ordinary extraction. It calls `extractAll` with `full: true` and a stand-in for
the store that returns no cursor and no kv value and keeps nothing written to it. For a stored event its `storedEvent`
returns one that no computed remainder equals, and null otherwise: OpenCode leaves out a remainder that equals the
stored one, and one without tokens of which none is stored. Each event whose stored one has no home is collected, from
the first input that holds it. `LocalStore.recordHomes` then stores each **stored** event with only `home` added, and
appends its archived line with the home, whatever hash the archive holds, since a reprice changes the store and not the
archive. Where the event was shipped, it stays shipped and its key is queued in `outbox_home`, and the sink sets `home`
alone (`upsertHomes`), after the events, where the row of the same device has none, so that nothing corrected in
Postgres is overwritten and no device's path lands on another's row. The device queued with a home is that of the stored
payload, which is what was shipped, and not of the outbox column, which keeps that of the first insert. The outbox holds
an event without a home without the field, as before this unit, so that an event read again before the pass is no
change. Reads, and events that are not stored, are ignored. A kv key `units:homes-recorded` is set when the pass has run
to the end, and the pass is skipped, with the key set, when no stored event lacks a home.

Rejected: resetting the cursors, as the first sync of unit 0012 and the enabling of `reads` do. That is a backfill,
which corrects token counts and prices again, and R7 allows neither.

### The traces (R1, R2, R3, R14)

* `trace-line.js`, pure: `parseTraceLine(text)` returns `{ line }` or `{ leftOut }`, a reason of the exported
  `LEFT_OUT`: `no role`, `another version`, `unknown harness`, `not of the contract's form`, `outside the bounds`. It
  checks in this order: a JSON object that has a `version`, the version, the harness, the form of the other fields, the
  role. So an unknown harness is reported also on a line without a role. The form: `harness` a string; `time` as
  `YYYY-MM-DDTHH:MM:SSZ`, a time that exists; `project` an absolute path; `unit`, `session` and `author` strings that
  are not empty, `unit` one directory name; `variant` and `role` null or a string that is not empty; the fields the
  contract names in its order; no string with a NUL or a lone surrogate,
  which Postgres would refuse. A field not named is ignored. The harness maps `claude` to `claude-code`, `agy` to
  `antigravity`, and `opencode`, `codex` and `junie` to themselves, by own properties only
* `traces.js`: `tracesOf(config)` gives the user's own trace first and then one per directory of
  `expandHomes(config.homes)`, leaving out one whose real path is that of the user's own home.
  `readTrace(trace, { device, detectRoot })` returns `{ state, labels, leftOut }`, with `state` one of `absent`,
  `refused` and `read`, and throws when the file is there and cannot be read. Only `ENOENT` and `ENOTDIR` mean absent: a
  directory that may not be entered is a trace that cannot be read
    * A trace of an extra home must pass `fileInHome`, else it is `refused`. The user's own may be a symlink, and throws
      when it is not a regular file, so that a FIFO cannot block the sync
    * The lines come from `readAppendedLines` with `NO_CURSORS` and `full: true`. One that is not `complete` is neither
      a label nor left out
    * The project of the label is the `project` of the home's entry, or for the user's own trace `projectRootOf` of the
      line's, unless `project.detectRoot` is false
    * A label of an extra home must pass `wellFormedUnitLabel` in `homes.js`, beside `wellFormed` and with its limits:
      the session 200 bytes, unit, variant and role 500 each, the line's project 4096, the time from 2000 to 2100. Else
      the line is `outside the bounds`
* Each sync reads every trace from its start, with no cursor. A trace is small, storing a label twice changes nothing,
  and a cursor would skip lines where the user removed the file and the new one got the same inode

### A label (R2, R4)

`record.js` gets `LABEL_FIELD_ORDER`, `makeLabel`, `labelKey`, `labelDay` and `LABEL_KIND`. The fields: `harness`,
`device`, `home`, `session_id`, `ts`, `project`, `unit`, `variant`, `role`, `logged_project`, the last one the `project`
as the line has it.

* `labelKey` is the SHA-256 in hex of the JSON array of `device`, `home`, `harness`, `session_id`, `ts`, `project`,
  `unit`, `variant` and `role`. A hash, since a key over those texts could pass the limit of a Postgres index
* A second key, `lineKey`, is the JSON array of the same fields with `logged_project` in place of `project`. Every line
  key taken is kept, in the table `outbox_label_line`, also that of a line whose `labelKey` is stored already.
  `recordLabel` takes a line only once, and stores its label only when the `labelKey` is not stored. So a line read
  again after its repository was renamed, or after the `project` of a `homes` entry changed, gives no second label: a
  label keeps the project it was first stored with, as an event does
* A stored label never changes. So `state.sqlite` gets `outbox_label`, with the columns of `outbox_read`, and needs no
  table of archive hashes. Each line taken is appended to `labels/YYYY-MM-DD.jsonl`, by the day of its time, and the
  archive is keyed by `lineKey`, so that a restore brings every line key back
* `restore-archive` inserts the labels that are missing, but none for a line key taken already, and `compact-archive`
  folds `labels/` too. Both print a line for labels as they do for reads
* Postgres gets `usage_label`, with `label_key` as its primary key, the fields above, and `synced_at`. The sink inserts
  with `ON CONFLICT (label_key) DO NOTHING`

The repair scripts are unchanged. After `retag-device.mjs` the next sync stores the labels of the traces on disk under
the new name.

### The sync and the flag (R4, R7, R17)

`FEATURE_FLAGS` becomes `["reads", "units"]`. After the extraction and before the stamp of the last sync, `runSync` with
`units` enabled runs the pass over the homes when its key is not set, then reads the traces, each in a transaction of
its own. A trace that is refused or cannot be read is skipped without a word, and `doctor` names it. With the flag
disabled neither runs, no trace is opened, and the report has `unitsDisabled: true`. Labels are shipped after the reads
whatever the flag says. `haveWork`, the backlog in the output and the stamp of the last ship count them.

`cmdSync` prints `  labels stored new=… unchanged=…`, or `  labels not stored: the feature flag "units" is disabled`.

### The views (R6, R8 to R12, R18)

Migration `006-add-unit-labels.sql` adds `usage_event.home`, `usage_label` with an index on `(harness, session_id)`, and
the two views below. `01-schema.sql` gets the same. The planner ran both views, twice over, in an in-memory Postgres,
and in `node:sqlite` with the same rows. Keep to syntax both accept (`CAST`, no `LATERAL`, no `::`), since the unit
tests run the views in SQLite.

```sql
CREATE OR REPLACE VIEW usage_attributed AS
SELECT
    event.harness,
    event.session_id,
    event.message_id,
    event.ts,
    event.model,
    event.project,
    label.unit,
    label.variant,
    label.role AS unit_role,
    CASE WHEN label.unit IS NOT NULL
         THEN CAST(jsonb_build_array(event.project, label.unit, label.variant) AS text) END AS unit_key,
    event.tokens,
    event.cost_usd
FROM (
    SELECT
        e.harness, e.session_id, e.message_id, e.ts, e.model, e.cost_usd,
        regexp_replace(COALESCE(e.project, '(unknown)'), '^.*/', '') AS project,
        e.input_tokens + e.output_tokens + e.reasoning_tokens
          + e.cache_read_tokens + e.cache_write_5m_tokens + e.cache_write_1h_tokens AS tokens,
        (SELECT l.label_key
         FROM usage_label l
         WHERE l.harness = e.harness AND l.session_id = e.session_id
           AND l.device = e.device AND l.home = e.home AND l.project = e.project
         ORDER BY l.ts < e.ts,
                  CASE WHEN l.ts >= e.ts THEN l.ts END,
                  CASE WHEN l.ts < e.ts THEN l.ts END DESC,
                  l.label_key
         LIMIT 1) AS label_key
    FROM usage_event e
) event
LEFT JOIN usage_label label ON label.label_key = event.label_key;

CREATE OR REPLACE VIEW usage_attributed_price AS
SELECT
    harness, session_id, message_id, ts, model, project, unit, variant, unit_role, unit_key, tokens,
    'list price' AS price,
    cost_usd
FROM usage_attributed
UNION ALL
SELECT
    a.harness, a.session_id, a.message_id, a.ts, a.model, a.project, a.unit, a.variant, a.unit_role, a.unit_key,
    a.tokens,
    scenario.name AS price,
    priced.cost_usd
FROM usage_attributed a
CROSS JOIN (SELECT DISTINCT scenario AS name FROM usage_scenario) scenario
LEFT JOIN usage_scenario priced
  ON priced.harness = a.harness AND priced.session_id = a.session_id AND priced.message_id = a.message_id
 AND priced.scenario = scenario.name AND priced.priced_by <> 'none';
```

`usage_attributed` has one row per event, with the label it belongs to or nulls. `usage_attributed_price` has one row
per event and price, with a null `cost_usd` where a scenario has no price for the event. So a sum is null exactly where
nothing is priced, and the count of null costs is the count of R12. Both compare the stored project whole for the label
and show its last segment.

### The dashboard (R8 to R12)

`server/grafana/dashboards/harness-units.json`, uid `harness-units`, title `Harness Units`, written by hand in the
format of `harness-runs.json`, range `now-90d` to `now`. The file provider loads it without a change to the
provisioning. Variables, all queries on `harness-pg` with `refresh: 1`:

| Name | Values | Query |
|---|---|---|
| `project` | many, with All as default | the last segments of `usage_event.project`, as on `harness-usage` |
| `role` | many, with All as default | `SELECT DISTINCT role FROM usage_label ORDER BY 1` |
| `cost` | one, default `list price` | `list price` first, then `SELECT DISTINCT scenario FROM usage_scenario` by name |
| `unit` | one | the units of `$project` in `usage_attributed`, the one used last first |

`role` has the `allValue` `SELECT DISTINCT role FROM usage_label`, which Grafana inserts as it is into
`unit_role IN ($role)`. Without it, All over no labels gives `IN ()`, an error on every device without AgentRite. The
`__value` of `unit` is `md5(unit_key)`, and its `__text` is project, unit and variant joined by ` · `. The value is of
the
key, since names from a sandbox could make two joined texts equal, and it is a hash, since `sqlstring` puts a backslash
before the double quotes of the key, which then equals no row.

Four tables, each reading `usage_attributed_price` with `price = ${cost:sqlstring}`:

1. **Units** (R9): per `unit_key`, with `unit_key IS NOT NULL`, `project IN ($project)` and `unit_role IN ($role)`:
   project, unit, `COALESCE(variant, '(none)')`, `count(DISTINCT (harness, session_id))`, tokens, cost and events
   without price. The range is only in `HAVING bool_or($__timeFilter(ts))`, so the figures are of the whole unit. The
   unit used last comes first
2. **Selected unit, per role, harness and model** (R10): `md5(unit_key) = ${unit:sqlstring}` and `unit_role IN ($role)`,
   no range
3. **Selected unit, per session and role** (R10): the same filters, with harness, models, session id, the time of the
   first usage, role, tokens, cost and events without price. The models and the time are of the session's usage for the
   unit in every role, so they come from a subquery per `(harness, session_id)` before the filter on the role. The
   description says so
4. **Usage in a unit and unattributed, per project** (R11): `project IN ($project) AND $__timeFilter(ts)`, with tokens,
   cost and events without price of each part by `FILTER (WHERE unit_key IS NOT NULL)` and `IS NULL`. It has no `$role`.
   A part without any event has tokens 0 and cost 0, by a `CASE` on its count, so that it does not read as unpriced

The columns of the unit in the first table and of the session in the third are wide enough for their values. The cost is
`sum(cost_usd)`. The cost columns have the unit `currencyUSD` and a value mapping of null to `no price`.

### `harness-usage units` (R18)

* `PostgresSink.unitsSince(since)` makes one query, so that the figures are of one moment: from
  `usage_attributed_price`, for the `unit_key`s with usage at or after `since`, grouped by unit, role, harness, session,
  model and price, with the sum of the tokens and of the cost, the count of null costs and the first `ts`
* `units-contract.js`, pure: `buildUnitsDocument({ since, rows })` gives the document of the spec. The rows of
  `list price` are the entries, the others their `scenarios`. A unit's figures are the sums of its entries, with costs
  added as whole millionths of a dollar, the scale of `numeric(14,6)`, so that they equal Postgres' sums. A scenario's
  cost is null where every part is null. Units come ordered by project, unit and variant, the one without a variant
  first, and entries by start, harness, session, role and model
* `parseSince` and the writing of a time move from `reads-contract.js` to `contract-time.js`, and the body of `cmdReads`
  becomes one function that both commands call with their flag, query and document. So the flag is held before the
  arguments are looked at, and every refusal and status is that of `reads`

### `doctor` (R13)

A check `unit traces` after `reads recorded`, absent with the flag disabled. It reads each trace with `readTrace`, as
the sync does. Per trace that is there it gives the home, the number of distinct labels, how many name a session without
stored
usage from that home, and the lines left out per reason. It fails, naming the trace, for one that is refused or cannot
be read, and for one with a line of `another version` or an `unknown harness`. Lines left out for the other reasons do
not fail it. Without any trace it passes and says so. Nothing a line holds is printed. `LocalStore.sessionsWithUsage()`
answers for a home, harness and session from one read of the outbox.

The check of the Postgres schema expects `usage_label` with its columns, the two views, and through `FIELD_ORDER` the
column `home`.

## Files

- `server/postgres/migrations/006-add-unit-labels.sql`: new
- `server/postgres/init/01-schema.sql`: the column, the table, its index and the two views
- `server/grafana/dashboards/harness-units.json`: new
- `agent/src/record.js`: `home`, the label and its kind
- `agent/src/archive.js`: `addedLater` in the source hash, and the header on what an archive holds
- `agent/src/homes.js`: `homeOf`, `homeEvents` with the input, `wellFormedUnitLabel`
- `agent/src/sources/claude-code.js`, `opencode.js`, `junie.js`, `codex.js`, `antigravity.js`: the stamp of the home
- `agent/src/ingest.js`: the stored home is kept
- `agent/src/event-homes.js`, `trace-line.js`, `traces.js`, `units-contract.js`, `contract-time.js`: new
- `agent/src/reads-contract.js`: without the two functions that move
- `agent/src/local-store.js`: labels, their archive, restore and compaction, the events without a home
- `agent/src/features.js`, `sync.js`, `sink-postgres.js`, `cli.js`, `doctor.js`: as above
- `agent/config.example.json`: `units` as `false`, and its comment
- `agent/test/helpers.js`: a `HOME` of its own for `scratch().run`, `units: false`, trace lines, the views in SQLite
- `agent/test/event-homes.test.js`, `trace-line.test.js`, `traces.test.js`, `labels.test.js`, `attribution.test.js`,
  `units-sync.test.js`, `units-contract.test.js`: new
- `agent/test/schema-parity.test.js`, `dashboards.test.js`, `features.test.js`, `features-cli.test.js`,
  `doctor.test.js`, `reads-contract.test.js`: extended
- `agent/test/sink-units.test.js`, `units-e2e.test.js`, `fixtures/sqlite-postgres.js`: new, for the review of
  `8c703d6`
- `README.md`

## Tasks

### Preparation, with no change of behavior

- [x] Move `parseSince` and `timeText` to `agent/src/contract-time.js`, import them where they are used and in
  `reads-contract.test.js`, and turn the body of `cmdReads` into a function that takes the command's name, its flag, the
  query and the builder of the document. The tests of `reads` pass unchanged but for the import (R18)
- [x] In `agent/test/helpers.js`, have `scratch().run` set `HOME` to a directory of the sandbox and return that path as
  `home`, so that no test opens a trace of the real home (R16)
- [x] Run `npm test` in `agent/`, and commit

### Tests

New exports are imported only in the new test files, so that the existing tests of a file still run at this commit. A
test in process sets `HOME` to a scratch directory before it imports the agent.

- [x] In `helpers.js`, add `traceLine(overrides)`, `writeTrace(home, lines)` and
  `attributionDatabase({ events, labels, scenarios })`. The last takes the two views from `01-schema.sql`, drops
  `OR REPLACE`, and runs them in an in-memory `node:sqlite` database over plain tables of the three kinds of rows, with
  `regexp_replace` and `jsonb_build_array` (writing `["a", "b", null]`) registered as functions (R16)
- [x] `event-homes.test.js`: each of the five sources stamps the own home and an extra home's, OpenCode's remainders
  included; a sync with the flag disabled records the home; a stored home is kept when another home presents the same
  ids; events stored without a home get it at the first sync with the flag enabled, with every other field of the
  payload unchanged although the transcript now has other tokens, the OpenCode remainder among them; one whose
  transcript is gone stays without; the second sync does not make the pass again; a failed pass is made again;
  `restore-archive` brings the home back; a `reprice` of an event without a home appends no line (R5, R7, R17)
- [x] `trace-line.test.js`: a valid line of each of the five harnesses; each reason, with its order; text that is no
  JSON, JSON that is no object, a time that does not exist, a NUL, the harness name `constructor`; an unknown field is
  ignored (R2, R3)
- [x] `traces.test.js`: the own trace and one per home; a home listed that is the user's own is read once; an absent
  trace; the own project resolved to its repository root, and not with `detectRoot` false; an extra home's project
  whatever the line says; lines after a bad one are read; a last line without a line feed is left, and read once it has
  one; a symlink out of the home, a directory and a FIFO in place of the trace; each bound of an extra home, and that
  the own trace is not held to them (R1, R2, R3, R14)
- [x] `labels.test.js`: a line read twice gives one label, also after its repository was renamed and after the `project`
  of its home changed; two lines equal in every field of a label give one; the same line in two homes gives two; labels
  stay when the trace is removed; a new trace in its place is read from its start; `restore-archive` into an empty store
  and `compact-archive` (R4)
- [x] `attribution.test.js`, over events and labels that real syncs stored: a label at, after and before the event's
  time; an event after the last label; two labels of one time, in either order of insertion; labels of two units, and of
  two projects, in one session; a line of an extra home that names a session of the user's own, with both filed under
  one project; another device; an event without a home; a label that arrives after the usage, with the stored events
  unchanged; a variant and the shared work as two units; a scenario with a price for some events, for none, and with
  `priced_by` `none`; the sum over all rows of one price equals the sum over all events (R5, R6, R7, R8, R12)
- [x] `units-sync.test.js`, with the sink faked as in `features-sync.test.js`: a sync with the flag disabled opens no
  trace, stores no label and says so, and its events equal those of a sync with it enabled; enabling it, also after
  syncs with it disabled, stores the labels on disk and attributes the usage recorded in between; labels queued before
  it was disabled are shipped; labels alone are work to ship, and after events; a failed ship leaves them queued;
  `restore-archive` and `compact-archive` with the flag disabled; a trace that cannot be read does not end the sync (R3,
  R4, R7, R17)
- [x] `units-contract.test.js`: the document of the spec from rows, key by key; entries that add up to the unit at costs
  such as 0.1 and 0.2; a scenario without any price as null with its count; no scenarios as `{}`; the order; the keys
  equal those of the example in the spec; `units` refuses as `reads` does with the flag disabled, whatever `--since`
  holds, with status 2 for a missing and a bad time, and status 1 with an unreachable Postgres. The query of
  `unitsSince`, run in `attributionDatabase`, gives whole units, and leaves out one without usage since the time (R18,
  R17)
- [x] `sink-units.test.js`, on a recording pool: the batches, parameters and conflict clause of `upsertLabels`, the
  batches of `upsertHomes`, its match of the device in either order of shipment, and what the schema check expects of
  the label table, the views and the home (R4, R5, R13)
- [x] `units-e2e.test.js`, by the command line with `fixtures/sqlite-postgres.js` in the place of Postgres: traces and
  transcripts through `sync` to the document of `units` (R4, R17, R18)
- [x] For the reviews: a shipped message read again before the pass is not sent as a whole, the pass leaves the other
  values of an archived line, and a label archive from before a change of project restores no second label (R4, R5, R7)
- [x] For the reviews: a home is shipped under the device of the stored payload, also where the outbox column holds a
  former name (R5)
- [x] `schema-parity.test.js`: `usage_label` equals `LABEL_FIELD_ORDER` with `label_key` and `synced_at`, in the schema
  and in migration 006; the two views are the same text in both; migration 006 adds `home` (R4, R5)
- [x] `dashboards.test.js`: `harness-units` has its uid, its four tables and its four variables with their defaults;
  every target holds `price = ${cost:sqlstring}`; panels 1 to 3 hold `IN ($role)` and panel 4 does not; panels 2 and 3
  hold no time filter; panel 1 has the time filter only in `HAVING`; the `allValue` of `role`;
  the mapping of null on every cost column (R8, R9, R10, R11, R12)
- [x] For the check in Grafana: `dashboards.test.js` holds the value of `unit` to `md5(unit_key)`, and the one
  comparison with it in panel 2 and the two in panel 3, of the subquery and of the usage, to the same (R10)
- [x] `features.test.js` and `features-cli.test.js`: the list holds `reads` and `units`, the example configuration has
  `units` as `false` and names it in `//features`, and `doctor` names a missing `units`. `doctor.test.js`: 30 checks,
  with `unit traces` after `reads recorded`; the check absent with the flag disabled; its counts; its failure for each
  case of R13, with the trace named; a pass with a line that is no JSON, with one without a role and without any trace;
  no value of a line in the detail (R13, R17)
- [x] Run `npm test`, confirm that only tests added or changed here fail, and commit

### Code

- [x] Write migration 006 in the form of 003 to 005: the context, that it goes on the server before a device runs this
  version, that it is safe to run again, the command, `BEGIN`, the changes, `COMMIT` and a verify query. Give
  `01-schema.sql` the same, and extend `missingTables` and `schemaGaps` (R4, R5, R6, R13)
- [x] Add `home` to the event, `addedLater` to the source hash, `homeOf`, the stamp in the five sources, and the rule in
  `ingestEvent` with the reason beside it (R5)
- [x] Write `trace-line.js`, `traces.js` and `wellFormedUnitLabel` (R1, R2, R3, R14)
- [x] Add the label to `record.js`, and to `local-store.js` its table, archive, `recordLabel`, shipping state, restore
  and compaction, with the lines `restore-archive` and `compact-archive` print (R4)
- [x] Add `units` to `FEATURE_FLAGS`, to `config.example.json` as `false` with a comment on what it turns on, and to the
  defaults of `scratch()` as `false` (R17)
- [x] Write `event-homes.js`, and wire the pass, the traces, the shipping of labels and the output into `runSync`,
  `PostgresSink.upsertLabels` and `cmdSync` (R4, R5, R7, R17)
- [x] Add the check `unit traces` and `sessionsWithUsage` (R13)
- [x] Write `units-contract.js` and `unitsSince`, and add the command and its usage text, with `(needs features.units)`
  (R18)
- [x] Write `harness-units.json` (R8, R9, R10, R11, R12)
- [x] Run `npm test` until it passes, and commit

### Documentation

- [x] In `README.md`, add a section `Units` after "Runs and reads": the trace and its path, which lines give a label,
  the fields and the archive of a label, that it keeps the project it was first stored with, the division by time with
  its rules, the recording of the home and the events of before this version, `harness-usage units` with its document,
  order and statuses, and every limitation of the spec's Decisions (R15)
- [x] In `README.md`, update what the unit changes elsewhere: "Feature flags" (`units`, what it covers, what disabling
  and enabling it does, and that `doctor` fails until it is set), "Commands", "Extra homes" (the trace that is read
  there with the flag, its bounds, and the sentence that the feature knows nothing about AgentRite), "`doctor` checks"
  (the new check and the schema), "Server stack" (migration 006 before a device runs this version, and the third
  dashboard with its selectors and tables), "How the modules relate", and "Data model" (`home`, `usage_label`, the two
  views and `labels/`) (R15)
- [x] Run `npx agentrite wrap README.md`, and commit

## Verification

- [x] `npm test` in `agent/` passes, also with `HOME` set to an empty directory, and `npm run check-changes` passes
- [x] In a throwaway Postgres, `postgres:17-alpine`, or where Docker is not available `@electric-sql/pglite` installed
  in a temporary directory outside the repository: from the `01-schema.sql` of the default branch, migration 006 applies
  twice, and the two views then equal those of the new `01-schema.sql` in `pg_get_viewdef`
- [x] There, with synthetic units of two projects, a variant, two roles in one session and a scenario that prices part
  of the events: the SQL of each variable and panel, with the macros and variables replaced, gives the expected rows,
  for the list price and the scenario, for all roles and one. Panels 2 and 3 each add up to the unit's row of panel 1,
  and the document of `harness-usage units` gives the figures of panel 1. Without any label no query fails, and all
  usage is unattributed
- [x] There, `unitsSince` over 100,000 events, 5,000 labels and 16 scenarios ends within the statement timeout of 30
  seconds. The planner measured 8 seconds in pglite. Record the time
- [x] In a throwaway Grafana, `grafana/grafana:11.4.0`, provisioned from `server/grafana/` on that Postgres: the three
  dashboards load, no panel shows an error with labels or without any, All and one role both filter, and a missing price
  shows as `no price`. Where Docker is not available, record that in `record.md`, and the check is the human's
- [x] Against a copy of real data, never the live installation: a copied data directory and configuration through
  `HARNESS_USAGE_DATA_DIR` and `HARNESS_USAGE_CONFIG`, with `units` as `true` and the DSN of a throwaway Postgres
  restored from a dump, with migration 006 applied. After `sync`, no stored event differs from before in anything but
  `home`, the sum over units and remainder equals the sum over all events, and `doctor --only "unit traces"` passes.
  Compare the unit 0171 of the kit with the $14.35 the spec gives. Where no real data is at hand, as in the sandbox,
  record that in `record.md`, and the check is the human's
- [x] Nothing is applied to the server or the live installation

## Commit Points

- [x] `feature-0022 Write the plan`: this plan and its log entry
- [x] `feature-0022 Share the time and the command of the JSON contracts`: the preparation
- [x] `feature-0022 Test the labels, the homes and the units`: the tests, failing
- [x] `feature-0022 Attribute usage to units and roles`: the code, the schema and the dashboard
- [x] `feature-0022 Document the units`: `README.md`
